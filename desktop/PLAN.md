# Desktop v1 implementation plan

The coordinator approved the complete dispatch brief as the specification. The fixed gateway contract takes precedence over the brief in case of conflict.

1. Rust domain: typed public DTOs, missing-data profit logic, account-time-zone dates, monotonic brake decisions, campaign/RSA validation and transactional CSV parsing. Write unit tests first.
2. Persistence/security: versioned SQLite migration, one database per gateway/user, Credential Manager session and Google tokens, no secret serialization or logging. Test migrations, isolation and imports.
3. Gateway/service: one Rust trait, HTTP and stateful mock implementations; sanitized errors, account selection, OAuth polling, report sync and brake, keyword lookup, paused creation, mutations, export and deletion. Test mock endpoints and error scenarios.
4. React: reuse website tokens; accessible navigation, authentication/connect/account picker, campaign dashboard/detail/chart, projects, keyword lookup, validated campaign wizard, commissions/import and settings. Write formatting/component tests before implementation.
5. Run Rust/Vitest/type checks, exercise the Windows app in mock mode, capture every screen outside Git, build NSIS installer, document evidence and remaining real-service checks. Commit locally on `feat/desktop-v1`; do not push/merge/deploy.

Security decisions: requests execute on Rust worker threads; webview has no HTTP/file/shell privileges. Gateway origins are HTTPS except loopback development; redirects are disabled. Changing gateway signs out before sending credentials to a different origin. Public results are assembled from allowlisted fields; raw auth/claim responses never cross IPC. Account deletion requires password and explicit local-data confirmation. Exports are local JSON and CSV ZIP with no credentials.
