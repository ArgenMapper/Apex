"""Interfaz de licencias y proveedor local gratuito v1.0 (100% offline)."""

from __future__ import annotations

from abc import ABC, abstractmethod
from core.features import Entitlements


class LicenseProvider(ABC):
    """Contrato abstracto para validación de licencias e inyección de entitlements."""

    @abstractmethod
    def get_entitlements(self) -> Entitlements:
        """Devuelve el conjunto inmutable de capacidades autorizadas."""

    @abstractmethod
    def validate(self, token: str) -> bool:
        """Valida una credencial o token de licencia sin efectos secundarios no deseados."""


class FreeLicenseProvider(LicenseProvider):
    """Proveedor v1.0 gratuito: todo lo Pro desactivado, núcleo local sin restricciones."""

    def get_entitlements(self) -> Entitlements:
        return Entitlements(enabled_features=frozenset(), tier="free_v1")

    def validate(self, token: str) -> bool:
        _ = token
        return False
