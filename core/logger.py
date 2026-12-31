"""Sistema de logging rotativo local sin datos sensibles."""

from __future__ import annotations

import logging
import os
import re
from logging.handlers import RotatingFileHandler
from pathlib import Path

_SENSITIVE_PATTERNS = re.compile(
    r"(amount_cents|opening_balance_cents|monthly_budget_cents|classified|summary|history|password|token)",
    re.IGNORECASE,
)


class PrivacyLogFilter(logging.Filter):
    """Evita que fragmentos con claves sensibles se escriban en el archivo de log."""

    def filter(self, record: logging.LogRecord) -> bool:
        msg = str(record.getMessage())
        if len(msg) > 600:
            record.msg = msg[:600] + "...[TRUNCATED]"
            record.args = ()
        if _SENSITIVE_PATTERNS.search(msg):
            record.msg = "[REDACTED_SENSITIVE_EVENT]"
            record.args = ()
        return True


def setup_logger(logs_dir: Path, name: str = "aegis") -> logging.Logger:
    """Configura un logger rotativo de máximo 5 archivos de 1 MB cada uno."""
    logs_dir.mkdir(parents=True, exist_ok=True)
    logger = logging.getLogger(name)
    logger.setLevel(logging.DEBUG if os.environ.get("AEGIS_DEBUG") == "1" else logging.INFO)
    logger.propagate = False

    if logger.handlers:
        for h in list(logger.handlers):
            h.close()
            logger.removeHandler(h)

    log_path = logs_dir / "aegis.log"
    formatter = logging.Formatter(
        fmt="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
        datefmt="%Y-%m-%dT%H:%M:%S%z",
    )
    privacy_filter = PrivacyLogFilter()

    file_handler = RotatingFileHandler(
        log_path,
        maxBytes=1_000_000,
        backupCount=5,
        encoding="utf-8",
    )
    file_handler.setFormatter(formatter)
    file_handler.addFilter(privacy_filter)
    logger.addHandler(file_handler)

    if os.environ.get("AEGIS_DEBUG") == "1":
        stream_handler = logging.StreamHandler()
        stream_handler.setFormatter(formatter)
        stream_handler.addFilter(privacy_filter)
        logger.addHandler(stream_handler)

    return logger
