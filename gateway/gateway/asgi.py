"""Uvicorn entrypoint. Importing this module refuses to start when gateway/.env is incomplete."""

import sys

from gateway.app import create_app
from gateway.config import load_settings
from gateway.errors import ConfigError

try:
    app = create_app(load_settings())
except ConfigError as exc:
    print(str(exc), file=sys.stderr)
    raise SystemExit(1) from None
