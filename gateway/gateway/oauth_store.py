"""In-process OAuth hand-off. Tokens stay here at most 300 seconds, then they are erased."""

from __future__ import annotations

import secrets
import threading
from dataclasses import dataclass
from datetime import datetime, timedelta

HANDOFF_SECONDS = 300


@dataclass
class Handoff:
    handle: str
    user_id: str
    state: str
    code_verifier: str
    created_at: datetime
    expires_at: datetime
    state_used: bool = False
    phase: str = "pending"  # pending, ready, denied
    refresh_token: str | None = None
    google_email: str | None = None


class HandoffStore:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._by_handle: dict[str, Handoff] = {}
        self._by_state: dict[str, str] = {}

    def begin(self, user_id: str, code_verifier: str, now: datetime) -> Handoff:
        handle = secrets.token_urlsafe(24)
        state = secrets.token_urlsafe(24)
        row = Handoff(
            handle=handle,
            user_id=user_id,
            state=state,
            code_verifier=code_verifier,
            created_at=now,
            expires_at=now + timedelta(seconds=HANDOFF_SECONDS),
        )
        with self._lock:
            self._purge_locked(now)
            self._by_handle[handle] = row
            self._by_state[state] = handle
        return row

    def take_state(self, state: str, now: datetime) -> Handoff | None:
        """Mark the state used. A second callback with the same state returns None."""
        with self._lock:
            self._purge_locked(now)
            handle = self._by_state.get(state)
            if handle is None:
                return None
            row = self._by_handle.get(handle)
            if row is None or row.state_used or now >= row.expires_at:
                return None
            row.state_used = True
            return row

    def mark_ready(self, handle: str, refresh_token: str, google_email: str | None, now: datetime) -> None:
        with self._lock:
            row = self._by_handle.get(handle)
            if row is None or now >= row.expires_at:
                return
            row.phase = "ready"
            row.refresh_token = refresh_token
            row.google_email = google_email

    def mark_denied(self, handle: str, now: datetime) -> None:
        with self._lock:
            row = self._by_handle.get(handle)
            if row is None or now >= row.expires_at:
                return
            row.phase = "denied"
            row.refresh_token = None
            row.google_email = None

    def claim(self, handle: str, user_id: str, now: datetime) -> tuple[str, str | None, str | None]:
        """Return (status, refresh_token, google_email). done erases the row."""
        with self._lock:
            row = self._by_handle.get(handle)
            if row is None or row.user_id != user_id:
                self._purge_locked(now)
                return ("missing", None, None)
            if now >= row.expires_at:
                self._drop_locked(row)
                return ("expired", None, None)
            if row.phase == "denied":
                self._drop_locked(row)
                return ("denied", None, None)
            if row.phase == "ready" and row.refresh_token:
                token = row.refresh_token
                email = row.google_email
                self._drop_locked(row)
                return ("done", token, email)
            return ("pending", None, None)

    def _drop_locked(self, row: Handoff) -> None:
        self._by_handle.pop(row.handle, None)
        self._by_state.pop(row.state, None)
        row.refresh_token = None

    def _purge_locked(self, now: datetime) -> None:
        stale = [row for row in self._by_handle.values() if now >= row.expires_at]
        for row in stale:
            self._drop_locked(row)
