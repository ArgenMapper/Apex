"""Entrada GUI sin consola (.pyw) para AEGIS // TERMINAL v1.0."""

from __future__ import annotations

import os
import sys

_APP_ROOT = os.path.dirname(os.path.abspath(__file__))
if _APP_ROOT not in sys.path:
    sys.path.insert(0, _APP_ROOT)

from main import main

if __name__ == "__main__":
    main()
