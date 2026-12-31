"""Colaboración a pequeña escala en la nube (plan Pro validado en el servidor)."""

from __future__ import annotations

import base64
import gzip
import json
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from .security import ProjectSecurityError, canonical, decode_project, encode_project

SHARE_MAX_RECIPIENTS = 5
SHARE_MAX_BYTES = 16 * 1024 * 1024
SHARE_VALID_ROLES = ("viewer", "commenter", "editor")


class CloudShareMixin:
    """Contrato cliente-servidor para compartir manuscritos con límites pequeños bajo plan Pro en la nube."""

    def _require_cloud_pro(self) -> tuple[dict[str, Any], str]:
        session_fn = getattr(self.provider, "authenticated_session", None)
        caps = self.provider.capabilities() if hasattr(self.provider, "capabilities") else {}
        if not session_fn or not caps.get("plans"):
            raise PermissionError(
                "Compartir documentos en la nube requiere conectar una cuenta con plan Pro verificado en el servidor."
            )
        user, token = session_fn()
        if not isinstance(user, dict) or user.get("plan") != "pro":
            raise PermissionError(
                "Esta función pertenece al plan Pro validado en la nube."
            )
        return user, str(token)

    def _share_rpc(self, operation: str, payload: dict[str, Any], token: str) -> dict[str, Any]:
        root = str(getattr(self.provider, "url", "")).rstrip("/").removesuffix("/auth/v1")
        if not root:
            raise ValueError("Proveedor en la nube sin URL configurada.")
        req_body = json.dumps({"operation": operation, **payload}, ensure_ascii=False).encode("utf-8")
        req = Request(
            f"{root}/rest/v1/rpc/strata_document_shares",
            data=req_body,
            headers={
                "apikey": str(getattr(self.provider, "key", "")),
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/json",
            },
            method="POST",
        )
        try:
            with urlopen(req, timeout=15) as resp:
                data = json.loads(resp.read(SHARE_MAX_BYTES).decode("utf-8"))
            if isinstance(data, dict):
                return {"ok": True, "mode": "cloud", **data}
            return {"ok": True, "mode": "cloud", "data": data}
        except HTTPError as exc:
            if exc.code in (400, 404):
                raise ValueError(
                    "El servicio remoto de enlaces compartidos aún no está desplegado en Supabase (RPC strata_document_shares)."
                ) from None
            if exc.code in (401, 403):
                raise PermissionError("Tu cuenta no tiene un plan Pro activo verificado en el servidor.") from None
            raise ValueError(f"Error del servidor al compartir ({exc.code}).") from None
        except (URLError, TimeoutError):
            raise ValueError("No se pudo conectar con la nube para gestionar documentos compartidos.") from None

    def share_status(self) -> dict[str, Any]:
        """Devuelve disponibilidad de compartir en la nube sin otorgar permisos localmente."""
        caps = self.provider.capabilities() if hasattr(self.provider, "capabilities") else {}
        user = self.provider.current_user() if hasattr(self.provider, "current_user") else None
        cloud_pro = bool(caps.get("plans") and isinstance(user, dict) and user.get("plan") == "pro")
        return {
            "ok": True,
            "cloud_connected": bool(caps.get("plans")),
            "cloud_pro": cloud_pro,
            "max_recipients": SHARE_MAX_RECIPIENTS,
            "max_mb": SHARE_MAX_BYTES // (1024 * 1024),
            "roles": list(SHARE_VALID_ROLES),
        }

    def share_create(
        self,
        project: Any,
        *,
        role: str = "viewer",
        max_uses: int = SHARE_MAX_RECIPIENTS,
        expires_hours: int = 72,
    ) -> dict[str, Any]:
        if not isinstance(project, dict) or not isinstance(project.get("document"), dict):
            raise ValueError("No hay un proyecto válido para compartir.")
        role_norm = str(role or "viewer").strip().lower()
        if role_norm not in SHARE_VALID_ROLES:
            raise ValueError("Rol inválido (usa viewer, commenter o editor).")
        uses_norm = max(1, min(SHARE_MAX_RECIPIENTS, int(max_uses or SHARE_MAX_RECIPIENTS)))
        ttl_hours = max(1, min(24 * 30, int(expires_hours or 72)))

        _, token = self._require_cloud_pro()
        clean = json.loads(canonical(project))
        encoded = encode_project(clean)
        raw = json.dumps(encoded, ensure_ascii=False).encode("utf-8")
        if len(raw) > SHARE_MAX_BYTES:
            raise ProjectSecurityError("El proyecto excede el límite de 16 MB para compartir en la nube.")
        blob_b64 = base64.b64encode(gzip.compress(raw, mtime=0)).decode("ascii")
        title = str(clean["document"].get("title") or "Documento")[:120]
        return self._share_rpc(
            "create",
            {
                "title": title,
                "role": role_norm,
                "max_uses": uses_norm,
                "expires_hours": ttl_hours,
                "payload_gz_b64": blob_b64,
            },
            token,
        )

    def share_list(self) -> dict[str, Any]:
        _, token = self._require_cloud_pro()
        return self._share_rpc("list", {}, token)

    def share_revoke(self, code: str) -> dict[str, Any]:
        clean_code = str(code or "").strip()[:64]
        if not clean_code:
            raise ValueError("Indica el código del enlace compartido.")
        _, token = self._require_cloud_pro()
        return self._share_rpc("revoke", {"share_code": clean_code}, token)

    def share_import(self, code: str) -> dict[str, Any]:
        clean_code = str(code or "").strip()[:64]
        if not clean_code:
            raise ValueError("Indica el código del documento compartido.")
        _, token = self._require_cloud_pro()
        res = self._share_rpc("fetch", {"share_code": clean_code}, token)
        blob_b64 = res.get("payload_gz_b64")
        if not blob_b64:
            raise ValueError("El servidor no devolvió un paquete de documento válido.")
        raw = base64.b64decode(blob_b64)
        project, _ = decode_project(raw)
        return {"ok": True, "project": project, "share": res.get("share") or {}}
