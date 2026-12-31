"""Registro central de Feature Flags, Entitlements inmutables y Bus de Eventos interno."""

from __future__ import annotations

import os
from collections import defaultdict
from dataclasses import dataclass, field
from enum import Enum
from typing import TYPE_CHECKING, Any, Callable

if TYPE_CHECKING:
    from core.licensing import LicenseProvider


class Feature(str, Enum):
    """Flags de arquitectura Pro previstos (todos desactivados en v1.0)."""

    CLOUD_SYNC = "cloud_sync"
    ENCRYPTED_VAULT = "encrypted_vault"
    UNLIMITED_CODEX = "unlimited_codex"
    ADVANCED_ANALYTICS = "advanced_analytics"
    CUSTOM_THEMES_EDITOR = "custom_themes_editor"
    PLUGINS = "plugins"
    AI_ASSISTANT = "ai_assistant"
    EXPORT_PDF_WIKI = "export_pdf_wiki"
    MULTI_PROFILE = "multi_profile"


@dataclass(frozen=True, slots=True)
class Entitlements:
    """Conjunto inmutable de capacidades activas para la instancia actual."""

    enabled_features: frozenset[Feature] = field(default_factory=frozenset)
    tier: str = "free_v1"

    def __post_init__(self) -> None:
        if not isinstance(self.enabled_features, frozenset):
            object.__setattr__(self, "enabled_features", frozenset(self.enabled_features))

    def has(self, feature: Feature) -> bool:
        return feature in self.enabled_features


_CURRENT_ENTITLEMENTS: Entitlements = Entitlements()


def _coerce_feature(feature: Feature | str) -> Feature | None:
    if isinstance(feature, Feature):
        return feature
    if isinstance(feature, str):
        norm = feature.strip()
        for f in Feature:
            if f.value == norm or f.name == norm.upper():
                return f
    return None


def configure_features(
    provider: "LicenseProvider",
    dev_flags_override: dict[str, Any] | None = None,
) -> Entitlements:
    """Inicializa los entitlements desde LicenseProvider.

    `dev_flags_override` solo se respeta cuando AEGIS_DEBUG=1 en el entorno.
    """
    global _CURRENT_ENTITLEMENTS
    base = provider.get_entitlements()
    active = set(base.enabled_features)

    if os.environ.get("AEGIS_DEBUG") == "1" and isinstance(dev_flags_override, dict):
        for raw_key, raw_val in dev_flags_override.items():
            feat = _coerce_feature(str(raw_key))
            if feat is not None and isinstance(raw_val, bool):
                if raw_val:
                    active.add(feat)
                else:
                    active.discard(feat)

    _CURRENT_ENTITLEMENTS = Entitlements(enabled_features=frozenset(active), tier=base.tier)
    return _CURRENT_ENTITLEMENTS


def reset_features() -> None:
    """Restablece todos los flags a su estado base desactivado (v1.0)."""
    global _CURRENT_ENTITLEMENTS
    _CURRENT_ENTITLEMENTS = Entitlements()


def get_current_entitlements() -> Entitlements:
    """Devuelve el objeto Entitlements inmutable actual."""
    return _CURRENT_ENTITLEMENTS


def is_enabled(feature: Feature | str) -> bool:
    """Único punto de consulta para verificar si un feature flag está habilitado."""
    coerced = _coerce_feature(feature)
    if coerced is None:
        return False
    return _CURRENT_ENTITLEMENTS.has(coerced)


def get_feature_snapshot() -> dict[str, bool]:
    """ instantánea de solo lectura de flags para inicializar <ProGate> en UI."""
    return {feat.value: is_enabled(feat) for feat in Feature}


EventHandler = Callable[[str, dict[str, Any]], None]


class EventBus:
    """Bus de eventos interno desacoplado para módulos, futuro sync y plugins."""

    def __init__(self) -> None:
        self._subscribers: dict[str, list[EventHandler]] = defaultdict(list)

    def subscribe(self, event_name: str, handler: EventHandler) -> Callable[[], None]:
        if handler not in self._subscribers[event_name]:
            self._subscribers[event_name].append(handler)

        def _unsub() -> None:
            self.unsubscribe(event_name, handler)

        return _unsub

    def unsubscribe(self, event_name: str, handler: EventHandler) -> None:
        handlers = self._subscribers.get(event_name)
        if handlers and handler in handlers:
            handlers.remove(handler)

    def emit(self, event_name: str, payload: dict[str, Any] | None = None) -> None:
        data = dict(payload) if payload else {}
        for handler in list(self._subscribers.get(event_name, ())):
            handler(event_name, data)
        for handler in list(self._subscribers.get("*", ())):
            handler(event_name, data)


# Instancia global del bus de eventos de dominio en Python
event_bus = EventBus()
