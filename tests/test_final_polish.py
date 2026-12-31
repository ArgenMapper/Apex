"""Pruebas de cierre para Desarrollo Personal (due_date calendario), Cuenta Global Supabase (Nivel 0 / 0 logros) y Mobile Solo Lectura."""

from __future__ import annotations

import json
import sys
import uuid
from pathlib import Path

import pytest
from PySide6.QtWidgets import QApplication

from apps.strata.core.auth import _global_cloud_config_path, configured_provider
from apps.strata.core.auth_supabase import SupabaseAuthProvider
from apps.strata.core.secrets import delete_secret, read_secret, read_wincred_secret, write_secret
from core.bridge import AegisBridge, compute_economy
from core.cloud_auth import (
    SUPABASE_ANON_KEY,
    SUPABASE_URL,
    AegisCloudManager,
    CloudAuthError,
    load_cloud_config,
)
from core.paths import PROJECT_ROOT, AppPaths
from core.storage import LocalJsonBackend


class _StubAuthProvider:
    def __init__(self) -> None:
        self._user: dict | None = None
        self.message = ""

    def capabilities(self) -> dict:
        return {"provider": "remote", "google": False, "password_recovery": True, "cloud_backups": True, "plans": True, "registration": True}

    def register(self, email: str, password: str, name: str) -> dict:
        _ = password
        self._user = {
            "id": f"uid-{abs(hash(email)) % 100000}",
            "email": email,
            "name": name,
            "avatar": "",
            "created_at": "2026-11-15T12:00:00Z",
            "plan": "free",
        }
        return dict(self._user)

    def login(self, email: str, password: str) -> dict:
        _ = password
        if self._user is None or self._user.get("email") != email:
            self._user = {
                "id": f"uid-{abs(hash(email)) % 100000}",
                "email": email,
                "name": email.split("@")[0],
                "avatar": "",
                "created_at": "2026-11-15T12:00:00Z",
                "plan": "free",
            }
        return dict(self._user)

    def current_user(self) -> dict | None:
        return dict(self._user) if self._user else None

    def logout(self) -> None:
        self._user = None


@pytest.fixture(scope="module")
def qt_app():
    app = QApplication.instance()
    if app is None:
        app = QApplication(sys.argv)
    return app


@pytest.fixture()
def sandbox_bridge(tmp_path: Path, qt_app):
    _ = qt_app
    paths = AppPaths.create(tmp_path / "AEGIS_FINAL")
    storage = LocalJsonBackend(paths=paths, clean_seed=False)
    storage.initialize()
    bridge = AegisBridge(storage=storage)
    return storage, bridge


def test_calendar_task_and_mission_due_date_persistence(sandbox_bridge) -> None:
    storage, bridge = sandbox_bridge

    # Crear tarea con fecha explícita en Calendario
    raw_create = bridge.dispatch(
        "task.create",
        json.dumps(
            {
                "title": "Revisión médica",
                "category": "daily",
                "attribute": "vitality",
                "difficulty": "medium",
                "due_date": "2026-11-24",
            }
        ),
    )
    created = json.loads(raw_create)
    assert created["ok"] is True
    tasks = created["data"]["command_state"]["tasks"]
    target = next(t for t in tasks if t["title"] == "Revisión médica")
    assert target["due_date"] == "2026-11-24"

    # Editar fecha y confirmar persistencia en disco
    raw_update = bridge.dispatch(
        "task.update",
        json.dumps(
            {
                "id": target["id"],
                "title": "Revisión médica confirmada",
                "due_date": "2026-11-29",
            }
        ),
    )
    updated = json.loads(raw_update)
    assert updated["ok"] is True
    reloaded = storage.load_command_state()
    reloaded_task = next(t for t in reloaded["tasks"] if t["id"] == target["id"])
    assert reloaded_task["due_date"] == "2026-11-29"

    # Nodo del Mapa de Objetivos también persiste due_date
    raw_node = bridge.dispatch(
        "mission.save_node",
        json.dumps(
            {
                "title": "Presentar tesis",
                "attribute": "intellect",
                "branch_id": "strategy",
                "x": 320,
                "y": 240,
                "due_date": "2026-12-03",
            }
        ),
    )
    node_res = json.loads(raw_node)
    assert node_res["ok"] is True
    reloaded2 = storage.load_command_state()
    camp_nodes = reloaded2["campaigns"]["items"][0]["nodes"]
    assert any(n.get("title") == "Presentar tesis" and n.get("due_date") == "2026-12-03" for n in camp_nodes)


def test_unified_supabase_config_shared_between_aegis_and_strata() -> None:
    global_cfg_path = PROJECT_ROOT / "core" / "conexion_nube.json"
    duplicate_strata_cfg = PROJECT_ROOT / "apps" / "strata" / "core" / "conexion_nube.json"

    assert global_cfg_path.is_file()
    assert not duplicate_strata_cfg.exists()
    assert _global_cloud_config_path() == global_cfg_path

    cfg = load_cloud_config()
    assert str(cfg.get("SUPABASE_URL") or "").startswith("https://")
    assert str(cfg.get("SUPABASE_ANON_KEY") or "").strip() != ""
    assert cfg.get("url") == cfg.get("SUPABASE_URL")
    assert cfg.get("public_key") == cfg.get("SUPABASE_ANON_KEY")
    assert SUPABASE_URL == cfg["SUPABASE_URL"]
    assert SUPABASE_ANON_KEY == cfg["SUPABASE_ANON_KEY"]
    assert cfg.get("recovery_enabled") is True

    provider = configured_provider()
    assert isinstance(provider, SupabaseAuthProvider)
    assert provider.url == cfg["SUPABASE_URL"].rstrip("/") + "/auth/v1"
    assert provider.key == cfg["SUPABASE_ANON_KEY"]
    assert provider.recovery_enabled is True


def test_cloud_account_isolation_starts_at_level_zero(tmp_path: Path) -> None:
    paths = AppPaths.create(tmp_path / "AEGIS_CLOUD")
    storage = LocalJsonBackend(paths=paths, clean_seed=False)
    storage.initialize()

    # El espacio local puede tener datos semilla previos
    stub = _StubAuthProvider()
    cloud = AegisCloudManager(storage, provider_factory=lambda _dir, _cfg: stub)

    reg_res = cloud.register("nuevo@ejemplo.com", "ClaveSegura1234", "Sofía")
    assert reg_res["status"]["user"]["email"] == "nuevo@ejemplo.com"

    # Nuevo perfil aislado comienza estrictamente en Nivel 0, 0 XP, 0 logros y 0 hábitos/tareas
    cloud_state = storage.load_command_state()
    op = cloud_state["operator"]
    econ = compute_economy(cloud_state)
    assert op["name"] == "Sofía"
    assert econ["total_xp"] == 0
    assert op["rank"].startswith("Nivel 0")
    assert op.get("equipped_title_id") in (None, "")
    assert len(cloud_state["tasks"]) == 0
    assert len(cloud_state["treasury"]["transactions"]) == 0

    # Mobile read-only bundle válido para sincronización Free
    mobile_snap = cloud.build_mobile_readonly_snapshot()
    assert mobile_snap["schema"] == "aegis.mobile.readonly.v1"
    assert mobile_snap["operator"]["name"] == "Sofía"
    assert isinstance(mobile_snap["finance"]["monthly_series"], list)
    assert isinstance(mobile_snap["strata_documents"], list)

    # Al cerrar sesión vuelve limpio al espacio local original sin borrar datos
    out_res = cloud.logout()
    assert out_res["status"]["user"] is None
    assert storage.active_account_id is None
    assert storage.paths.base_dir == paths.base_dir


def test_task_due_time_and_finance_layout_mode_persistence(sandbox_bridge) -> None:
    storage, bridge = sandbox_bridge

    # Crear evento con fecha y hora exacta HH:MM
    raw = bridge.dispatch(
        "task.create",
        json.dumps(
            {
                "title": "Bloque estudio",
                "category": "daily",
                "attribute": "intellect",
                "difficulty": "low",
                "due_date": "2026-11-27",
                "due_time": "14:30",
            }
        ),
    )
    res = json.loads(raw)
    assert res["ok"] is True
    created = next(t for t in res["data"]["command_state"]["tasks"] if t["title"] == "Bloque estudio")
    assert created["due_time"] == "14:30"

    # Ronda 22: layout_mode se normaliza al estándar único 'bento' (sin Diseño B/C)
    res_term = json.loads(bridge.dispatch("treasury.config", json.dumps({"layout_mode": "terminal"})))
    assert res_term["ok"] is True
    assert res_term["data"]["command_state"]["treasury"]["layout_mode"] == "bento"

    res_exec = json.loads(bridge.dispatch("treasury.config", json.dumps({"layout_mode": "executive"})))
    assert res_exec["ok"] is True
    assert storage.load_command_state()["treasury"]["layout_mode"] == "bento"


@pytest.mark.skipif(sys.platform != "win32", reason="Windows Credential Manager + DPAPI solo aplica en Windows")
def test_windows_wincred_dpapi_session_storage_and_logout_cleanup(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    accounts_dir = tmp_path / "accounts"
    provider = SupabaseAuthProvider(
        "https://njuwgsgzgvwprmdxyaoe.supabase.co",
        SUPABASE_ANON_KEY,
        directory=accounts_dir,
        options={"recovery_enabled": True},
    )
    session_payload = {
        "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test_access_token_value",
        "refresh_token": "test_refresh_token_secret_12345",
        "expires_in": 3600,
        "expires_at": 9999999999,
        "token_type": "bearer",
        "user": {
            "id": "665ad298-a936-4e6f-8601-a0421de02910",
            "email": "usuario@ejemplo.com",
            "user_metadata": {"name": "Operador Seguro", "extra": "x" * 1800},
        },
    }
    provider._save(session_payload)
    assert provider.path.is_file()

    raw_disk = provider.path.read_text(encoding="utf-8")
    assert "test_access_token_value" not in raw_disk
    assert "test_refresh_token_secret_12345" not in raw_disk
    assert "usuario@ejemplo.com" not in raw_disk

    disk_obj = json.loads(raw_disk)
    assert disk_obj["storage"] == "wincred+dpapi"
    assert disk_obj["wincred_target"].startswith("AEGIS.SupabaseSession.")

    decrypted_disk = read_secret(provider.path)
    assert decrypted_disk["access_token"] == session_payload["access_token"]
    assert decrypted_disk["refresh_token"] == session_payload["refresh_token"]

    wincred_entry = read_wincred_secret(provider.path)
    assert wincred_entry["access_token"] == session_payload["access_token"]
    assert wincred_entry["refresh_token"] == session_payload["refresh_token"]

    # Simular logout y verificar limpieza total de disco + Administrador de Credenciales
    called_logout: list[str] = []
    monkeypatch.setattr(provider, "_request", lambda endpoint, data=None, token=None, method=None, extra_headers=None: called_logout.append(endpoint) or {})
    provider.logout()
    assert "/logout" in called_logout
    assert not provider.path.exists()
    assert read_wincred_secret(provider.path) == {}
    delete_secret(provider.path)


def test_shared_strata_docs_uuidv4_readonly_flow(tmp_path: Path, qt_app, monkeypatch: pytest.MonkeyPatch) -> None:
    _ = qt_app
    paths = AppPaths.create(tmp_path / "AEGIS_SHARE")
    storage = LocalJsonBackend(paths=paths, clean_seed=False)
    storage.initialize()
    bridge = AegisBridge(storage=storage)

    class _RemoteStubProvider(_StubAuthProvider):
        url = "https://njuwgsgzgvwprmdxyaoe.supabase.co/auth/v1"
        key = SUPABASE_ANON_KEY

        def authenticated_session(self):
            if not self._user:
                raise ValueError("Inicia sesión primero.")
            return dict(self._user), "jwt-token-test"

    stub = _RemoteStubProvider()
    stub.register("autor@ejemplo.com", "ClaveSegura1234", "Autora")
    cloud = AegisCloudManager(storage, provider_factory=lambda _dir, _cfg: stub)
    bridge._cloud = cloud

    fake_db: dict[str, dict] = {}

    def _fake_rest(base_url, anon_key, token, endpoint, *, method="GET", body=None, prefer=None):
        from urllib.parse import parse_qs

        _ = (base_url, anon_key, token, prefer)
        if endpoint == "/shared_strata_docs" and method == "POST":
            doc_id = body["id"]
            assert uuid.UUID(doc_id).version == 4
            row = {
                **body,
                "plan_tier": "free",
                "views_count": 0,
                "created_at": "2026-11-16T05:00:00Z",
            }
            fake_db[doc_id] = row
            return [row]
        if endpoint.startswith("/shared_strata_docs?") and method == "GET":
            qs = parse_qs(endpoint.split("?", 1)[1])
            if "id" in qs:
                doc_id = qs["id"][0].removeprefix("eq.")
                return [fake_db[doc_id]] if doc_id in fake_db else []
            return list(fake_db.values())
        if endpoint.startswith("/shared_strata_docs?") and method == "DELETE":
            qs = parse_qs(endpoint.split("?", 1)[1])
            doc_id = qs.get("id", [""])[0].removeprefix("eq.")
            fake_db.pop(doc_id, None)
            return {}
        return {}

    monkeypatch.setattr(cloud, "_rest_request", _fake_rest)

    created = json.loads(
        bridge.dispatch(
            "cloud.strata.share_readonly",
            json.dumps(
                {
                    "title": "Capítulo I — Crónica",
                    "doc_payload": {
                        "schema": "strata.readonly.v1",
                        "plain_text": "Primera escena compartida en modo lectura.",
                    },
                }
            ),
        )
    )
    assert created["ok"] is True
    shared_doc = created["data"]["shared_doc"]
    doc_uuid = shared_doc["id"]
    assert uuid.UUID(doc_uuid).version == 4
    assert shared_doc["access_mode"] == "read_only"
    assert shared_doc["plan_tier"] == "free"
    assert shared_doc["word_count"] == 6

    # Rechazar identificadores que no sean UUIDv4
    bad_uuid = str(uuid.uuid1())
    bad_res = json.loads(bridge.dispatch("cloud.strata.fetch_readonly", json.dumps({"id": bad_uuid})))
    assert bad_res["ok"] is False

    fetched = json.loads(bridge.dispatch("cloud.strata.fetch_readonly", json.dumps({"id": doc_uuid})))
    assert fetched["ok"] is True
    assert fetched["data"]["read_only"] is True
    assert fetched["data"]["document"]["title"] == "Capítulo I — Crónica"

    listed = json.loads(bridge.dispatch("cloud.strata.list_shared", "{}"))
    assert listed["ok"] is True
    assert len(listed["data"]["shared_docs"]) == 1

    deleted = json.loads(bridge.dispatch("cloud.strata.delete_shared", json.dumps({"id": doc_uuid})))
    assert deleted["ok"] is True
    assert deleted["data"]["deleted"] is True
    assert len(deleted["data"]["shared_docs"]) == 0


def test_repeated_login_logout_login_and_corrupt_secret_resilience(tmp_path: Path, monkeypatch) -> None:
    from apps.strata.core.auth_supabase import SupabaseAuthProvider
    from apps.strata.core.secrets import delete_secret, read_secret, read_wincred_secret
    from core.bridge import AegisBridge
    from core.cloud_auth import AegisCloudManager
    from core.paths import AppPaths
    from core.storage import LocalJsonBackend

    monkeypatch.delenv("AEGIS_CLOUD_LOCAL_FALLBACK", raising=False)
    paths = AppPaths.create(tmp_path / "AEGIS_RELOGIN")
    storage = LocalJsonBackend(paths=paths, clean_seed=False)
    storage.initialize()
    bridge = AegisBridge(storage)
    provider = SupabaseAuthProvider(
        "https://njuwgsgzgvwprmdxyaoe.supabase.co",
        "anon-key-test",
        directory=tmp_path / "accounts",
    )

    uid = "11111111-1111-4111-8111-111111111111"
    login_count = 0

    def _fake_supa_req(endpoint, data=None, token=None, method=None, extra_headers=None):
        nonlocal login_count
        _ = extra_headers
        eff_method = method or ("POST" if data is not None else "GET")
        if endpoint == "/token?grant_type=password":
            login_count += 1
            return {
                "access_token": f"tok-{login_count}",
                "refresh_token": f"ref-{login_count}",
                "expires_in": 3600,
                "user": {
                    "id": uid,
                    "email": data["email"],
                    "user_metadata": {"name": "Kaiden"},
                },
            }
        if endpoint == "/user" and eff_method == "GET":
            if token == "dead-token":
                raise ValueError("session_not_found")
            return {
                "id": uid,
                "email": "kaiden@ejemplo.com",
                "user_metadata": {"name": "Kaiden"},
                "created_at": "2026-11-16T00:00:00Z",
            }
        if endpoint.startswith("/profiles"):
            return [{"plan_tier": "free", "level": 0, "xp": 0, "achievements_count": 0, "verified_achievements": [], "friend_code": "#AEGIS-1111", "display_name": "Kaiden"}]
        if endpoint == "/logout":
            return {}
        return {}

    monkeypatch.setattr(provider, "_request", _fake_supa_req)
    cloud = AegisCloudManager(storage, provider_factory=lambda _dir, _cfg: provider)
    bridge._cloud = cloud

    r1 = json.loads(bridge.dispatch("cloud.auth.login", json.dumps({"email": "kaiden@ejemplo.com", "password": "ClaveSegura1234"})))
    assert r1["ok"] is True
    assert r1["data"]["cloud_auth"]["user"]["friend_code"] == "#APEX-1111"
    assert read_wincred_secret(provider.path)["access_token"] == "tok-1"

    out1 = json.loads(bridge.dispatch("cloud.auth.logout", "{}"))
    assert out1["ok"] is True
    assert out1["data"]["cloud_auth"]["user"] is None
    assert not provider.path.exists()
    assert read_wincred_secret(provider.path) == {}

    # Simular archivo corrupto residual antes de volver a iniciar sesión
    provider.path.parent.mkdir(parents=True, exist_ok=True)
    provider.path.write_text("{corrupt", encoding="utf-8")
    assert read_secret(provider.path) == {}

    r2 = json.loads(bridge.dispatch("cloud.auth.login", json.dumps({"email": "kaiden@ejemplo.com", "password": "ClaveSegura1234"})))
    assert r2["ok"] is True
    assert r2["data"]["cloud_auth"]["user"]["email"] == "kaiden@ejemplo.com"
    assert read_wincred_secret(provider.path)["access_token"] == "tok-2"
    delete_secret(provider.path)


def test_otp_password_recovery_and_strata_session_propagation(tmp_path: Path, monkeypatch) -> None:
    import urllib.request
    from threading import Thread
    from http.server import ThreadingHTTPServer
    from apps.strata.core.auth_supabase import SupabaseAuthProvider
    from apps.strata.core.secrets import delete_secret
    from apps.strata.core.server import make_handler
    from core.bridge import AegisBridge
    from core.cloud_auth import AegisCloudManager
    from core.paths import AppPaths
    from core.storage import LocalJsonBackend

    monkeypatch.delenv("AEGIS_CLOUD_LOCAL_FALLBACK", raising=False)
    paths = AppPaths.create(tmp_path / "AEGIS_OTP")
    storage = LocalJsonBackend(paths=paths, clean_seed=False)
    storage.initialize()
    bridge = AegisBridge(storage)
    provider = SupabaseAuthProvider(
        "https://njuwgsgzgvwprmdxyaoe.supabase.co",
        "anon-key-test",
        directory=tmp_path / "accounts",
    )
    uid = "22222222-2222-4222-8222-222222222222"
    state = {"password": "OldPassword1234", "verified": False}

    def _fake_supa_req(endpoint, data=None, token=None, method=None, extra_headers=None):
        _ = (token, extra_headers)
        eff_method = method or ("POST" if data is not None else "GET")
        if endpoint == "/otp":
            assert data["create_user"] is False
            return {}
        if endpoint == "/verify":
            assert data["token"] == "654321"
            state["verified"] = True
            return {"access_token": "otp-tok-1", "refresh_token": "otp-ref-1", "expires_in": 3600}
        if endpoint == "/user" and eff_method == "PUT":
            state["password"] = data["password"]
            return {"id": uid}
        if endpoint == "/user" and eff_method == "GET":
            return {"id": uid, "email": "otp@ejemplo.com", "user_metadata": {"name": "Usuario OTP"}}
        if endpoint.startswith("/profiles"):
            return [{"plan_tier": "pro", "level": 3, "xp": 420, "achievements_count": 2, "friend_code": "#AEGIS-2222"}]
        return {}

    monkeypatch.setattr(provider, "_request", _fake_supa_req)
    cloud = AegisCloudManager(storage, provider_factory=lambda _dir, _cfg: provider)
    bridge._cloud = cloud

    rec = json.loads(bridge.dispatch("cloud.auth.recover", json.dumps({"email": "otp@ejemplo.com"})))
    assert rec["ok"] is True
    assert rec["data"]["otp_flow"] is True

    ver = json.loads(
        bridge.dispatch(
            "cloud.auth.verify_otp",
            json.dumps({"email": "otp@ejemplo.com", "otp_code": "654321", "new_password": "NewStrongPass2026"}),
        )
    )
    assert ver["ok"] is True
    assert state["verified"] is True
    assert state["password"] == "NewStrongPass2026"

    sess_payload = cloud.get_strata_session_payload()
    assert sess_payload["authenticated"] is True
    assert sess_payload["access_token"] == "otp-tok-1"
    assert sess_payload["plan_tier"] == "pro"
    assert sess_payload["user"]["friend_code"] == "#APEX-2222"

    handler = make_handler(lambda action, data: {"ok": True}, auth_provider=provider, cloud_manager=cloud)
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    th = Thread(target=srv.serve_forever, daemon=True)
    th.start()
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{srv.server_port}/api/cloud/session", timeout=5) as resp:
            got = json.loads(resp.read().decode("utf-8"))
        assert got["ok"] is True
        assert got["authenticated"] is True
        assert got["access_token"] == "otp-tok-1"
        assert got["user"]["friend_code"] == "#APEX-2222"
    finally:
        srv.shutdown()
        srv.server_close()
        delete_secret(provider.path)


def test_friends_and_collaborative_strata_live_merge_via_bridge(tmp_path: Path, monkeypatch) -> None:
    from core.bridge import AegisBridge
    from core.cloud_auth import AegisCloudManager
    from core.paths import AppPaths
    from core.storage import LocalJsonBackend

    monkeypatch.delenv("AEGIS_CLOUD_LOCAL_FALLBACK", raising=False)
    paths = AppPaths.create(tmp_path / "AEGIS_FRIENDS")
    storage = LocalJsonBackend(paths=paths, clean_seed=False)
    storage.initialize()
    bridge = AegisBridge(storage)

    alice_id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    bob_id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"

    class _StubAuth:
        def current_user(self):
            return {"id": alice_id, "name": "Alice", "email": "alice@ejemplo.com", "plan_tier": "free", "plan": "free", "pro": False, "plan_verified": True, "friend_code": "#AEGIS-AAAA"}

        def authenticated_session(self):
            return self.current_user(), "tok-alice"

    cloud = AegisCloudManager(storage, provider_factory=lambda _dir, _cfg: _StubAuth())
    bridge._cloud = cloud

    friends_mem = {"friends": [], "incoming": [{"id": bob_id, "display_name": "Bob", "friend_code": "#AEGIS-BBBB", "level": 1}], "outgoing": []}
    collab_docs: dict[str, dict] = {}

    def _fake_rest(base_url, anon_key, token, endpoint, *, method="GET", body=None, prefer=None):
        from urllib.parse import parse_qs

        _ = (base_url, anon_key, token, prefer)
        if endpoint == "/rpc/aegis_friends_rpc":
            op = body["operation"]
            if op == "request":
                friends_mem["outgoing"].append({"id": bob_id, "display_name": "Bob", "friend_code": "#AEGIS-BBBB"})
            elif op == "accept":
                friends_mem["incoming"] = [r for r in friends_mem["incoming"] if r["id"] != body["target_id"]]
                friends_mem["friends"].append({"id": bob_id, "display_name": "Bob", "friend_code": "#AEGIS-BBBB", "level": 1})
            elif op == "remove":
                friends_mem["friends"] = [f for f in friends_mem["friends"] if f["id"] != body["target_id"]]
            return {"my_id": alice_id, "my_code": "#AEGIS-AAAA", "friends": friends_mem["friends"], "incoming_requests": friends_mem["incoming"], "outgoing_requests": friends_mem["outgoing"]}

        if endpoint == "/shared_strata_docs" and method == "POST":
            row = {**body, "created_at": "2026-11-16T05:00:00Z", "updated_at": "2026-11-16T05:00:00Z"}
            collab_docs[body["id"]] = row
            return [row]
        if endpoint.startswith("/shared_strata_docs?") and method == "GET":
            qs = parse_qs(endpoint.split("?", 1)[1])
            if "id" in qs:
                did = qs["id"][0].removeprefix("eq.")
                return [collab_docs[did]] if did in collab_docs else []
            return list(collab_docs.values())
        if endpoint.startswith("/shared_strata_docs?") and method == "PATCH":
            qs = parse_qs(endpoint.split("?", 1)[1])
            did = qs["id"][0].removeprefix("eq.")
            collab_docs[did].update(body)
            return [collab_docs[did]]
        return {}

    monkeypatch.setattr(cloud, "_rest_request", _fake_rest)

    req_res = json.loads(bridge.dispatch("cloud.friends.request", json.dumps({"query": "#AEGIS-BBBB"})))
    assert req_res["ok"] is True
    assert len(req_res["data"]["friends_state"]["outgoing_requests"]) == 1

    acc_res = json.loads(bridge.dispatch("cloud.friends.accept", json.dumps({"target_id": bob_id})))
    assert acc_res["ok"] is True
    assert len(acc_res["data"]["friends_state"]["friends"]) == 1

    sh_res = json.loads(
        bridge.dispatch(
            "cloud.strata.share_friend",
            json.dumps(
                {
                    "friend_id": bob_id,
                    "access_mode": "edit",
                    "title": "Plan Conjunto",
                    "doc_payload": {
                        "version": 1,
                        "document": {
                            "title": "Plan Conjunto",
                            "sheets": [
                                {"id": "sheet-1", "name": "Capitulo 1", "pages": ["<p>Inicio Alice</p>"]},
                            ],
                        },
                    },
                }
            ),
        )
    )
    assert sh_res["ok"] is True
    doc_id = sh_res["data"]["id"]

    # Simular que el servidor avanzó a rev 2 con una hoja nueva sheet-2 agregada por Bob
    collab_docs[doc_id]["revision"] = 2
    collab_docs[doc_id]["doc_payload"] = {
        "version": 1,
        "document": {
            "title": "Plan Conjunto",
            "sheets": [
                {"id": "sheet-1", "name": "Capitulo 1", "pages": ["<p>Inicio Alice</p>"]},
                {"id": "sheet-2", "name": "Capitulo Bob", "pages": ["<p>Escena Bob</p>"]},
            ],
        },
    }

    # Alice sincroniza con base_revision=1 editando sheet-1 y añadiendo sheet-3 -> ambos cambios se preservan sin pisarse
    sync_res = json.loads(
        bridge.dispatch(
            "cloud.strata.collab_sync",
            json.dumps(
                {
                    "id": doc_id,
                    "base_revision": 1,
                    "title": "Plan Conjunto",
                    "doc_payload": {
                        "version": 1,
                        "document": {
                            "title": "Plan Conjunto",
                            "sheets": [
                                {"id": "sheet-1", "name": "Capitulo 1", "pages": ["<p>Editado Alice</p>"]},
                                {"id": "sheet-3", "name": "Notas Alice", "pages": ["<p>Anexo</p>"]},
                            ],
                        },
                    },
                }
            ),
        )
    )
    assert sync_res["ok"] is True
    assert sync_res["data"]["conflict_merged"] is True
    assert sync_res["data"]["revision"] == 3
    merged_ids = [s["id"] for s in sync_res["data"]["document"]["doc_payload"]["document"]["sheets"]]
    assert set(merged_ids) == {"sheet-1", "sheet-2", "sheet-3"}


def test_windows_packaging_and_mobile_pwa_artifacts() -> None:
    import build_windows

    root = Path(__file__).resolve().parent.parent
    iss = root / "installer" / "aegis_setup.iss"
    assert iss.is_file()
    iss_text = iss.read_text(encoding="utf-8")
    assert "Strata.Project" in iss_text
    assert ".strata" in iss_text
    assert "strata_doc.ico" in iss_text
    assert 'Excludes: "data\\*,data' in iss_text
    assert callable(build_windows.build_windows_release)

    pwa_dir = root / "mobile_pwa"
    for fname in ("manifest.json", "service-worker.js", "index.html", "styles.css", "app.js", "icon-192.png", "icon-512.png"):
        assert (pwa_dir / fname).is_file(), f"Falta {fname} en mobile_pwa"
    manifest = json.loads((pwa_dir / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["display"] == "standalone"
    assert len(manifest["icons"]) >= 2
    assert (pwa_dir / "icon-192.png").read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
    assert (pwa_dir / "icon-512.png").read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
    app_js = (pwa_dir / "app.js").read_text(encoding="utf-8")
    assert "njuwgsgzgvwprmdxyaoe.supabase.co" in app_js
    assert "/auth/v1/verify" in app_js
    assert "localStorage.setItem" not in app_js
    assert "sessionStorage.setItem" not in app_js


def test_otp_single_request_no_recover_fallback_and_429_message(tmp_path: Path, monkeypatch) -> None:
    import io
    from urllib.error import HTTPError
    from apps.strata.core.auth_supabase import SupabaseAuthProvider
    from apps.strata.core.secrets import delete_secret

    provider = SupabaseAuthProvider(
        "https://njuwgsgzgvwprmdxyaoe.supabase.co",
        "anon-key-test",
        directory=tmp_path / "accounts",
    )
    calls: list[tuple[str, dict | None, str | None]] = []

    def _mock_urlopen(req, timeout=20):
        _ = timeout
        url = req.full_url
        endpoint = "/" + url.split("/auth/v1/", 1)[1] if "/auth/v1/" in url else url
        payload = json.loads(req.data.decode("utf-8")) if req.data else None
        method = req.get_method()
        calls.append((endpoint, payload, method))

        class _Resp:
            def __init__(self, body: dict):
                self._raw = json.dumps(body).encode("utf-8")

            def read(self):
                return self._raw

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        if endpoint == "/otp":
            return _Resp({})
        if endpoint == "/verify":
            return _Resp({"access_token": "tok-otp-ok", "refresh_token": "ref-otp-ok", "expires_in": 3600})
        if endpoint == "/user" and method == "PUT":
            return _Resp({"id": "33333333-3333-4333-8333-333333333333"})
        if endpoint == "/user" and method == "GET":
            return _Resp({"id": "33333333-3333-4333-8333-333333333333", "email": "otp@ejemplo.com", "user_metadata": {"name": "OTP Ok"}})
        if "/rest/v1/profiles" in url:
            return _Resp([])
        return _Resp({})

    monkeypatch.setattr("apps.strata.core.auth_supabase.urlopen", _mock_urlopen)

    res = provider.recover_password("otp@ejemplo.com")
    assert res["ok"] is True
    otp_endpoints = [c for c in calls if c[0] in ("/otp", "/recover")]
    assert len(otp_endpoints) == 1
    assert otp_endpoints[0][0] == "/otp"
    assert otp_endpoints[0][1] == {"email": "otp@ejemplo.com", "create_user": False}

    calls.clear()
    user = provider.verify_recovery_otp("otp@ejemplo.com", " 123 456 ", "NewClaveSegura99")
    assert user["email"] == "otp@ejemplo.com"
    verify_calls = [c for c in calls if c[0] == "/verify"]
    assert len(verify_calls) == 1
    assert verify_calls[0][1] == {"type": "email", "email": "otp@ejemplo.com", "token": "123456"}
    put_calls = [c for c in calls if c[0] == "/user" and c[2] == "PUT"]
    assert len(put_calls) == 1
    assert put_calls[0][1] == {"password": "NewClaveSegura99"}
    delete_secret(provider.path)

    # Validar mensaje claro en 429 over_email_send_rate_limit
    def _mock_429(req, timeout=20):
        _ = timeout
        raise HTTPError(
            req.full_url,
            429,
            "Too Many Requests",
            hdrs={},
            fp=io.BytesIO(json.dumps({"error_code": "over_email_send_rate_limit"}).encode("utf-8")),
        )

    monkeypatch.setattr("apps.strata.core.auth_supabase.urlopen", _mock_429)
    with pytest.raises(ValueError) as exc_info:
        provider.recover_password("otp@ejemplo.com")
    assert "Límite gratuito de 2 correos/hora de Supabase alcanzado" in str(exc_info.value)


def test_student_mode_eisenhower_academic_tags_loans_and_credit_card_schemas(tmp_path: Path) -> None:
    from core.bridge import AegisBridge
    from core.paths import AppPaths
    from core.schemas import validate_command_state
    from core.storage import LocalJsonBackend

    paths = AppPaths.create(tmp_path / "AEGIS_STUDENT_FIN")
    storage = LocalJsonBackend(paths=paths, clean_seed=False)
    storage.initialize()
    bridge = AegisBridge(storage=storage)

    t_res = json.loads(
        bridge.dispatch(
            "task.create",
            json.dumps(
                {
                    "title": "Rendir Parcial de Algoritmos",
                    "category": "daily",
                    "difficulty": "medium",
                    "attribute": "intellect",
                    "due_date": "2026-11-20",
                    "due_time": "09:00",
                    "urgent": True,
                    "important": True,
                    "academic_tag": "parcial",
                    "subtasks": [],
                }
            ),
        )
    )
    assert t_res["ok"] is True
    task_obj = t_res["data"]["task"]
    assert task_obj["urgent"] is True
    assert task_obj["important"] is True
    assert task_obj["academic_tag"] == "parcial"

    sw_res = json.loads(
        bridge.dispatch(
            "growth.student.save",
            json.dumps(
                {
                    "mode": "student",
                    "internship": {
                        "goal_hours": 200,
                        "deadline": "2027-02-28",
                        "institution": "Laboratorio Sistemas",
                        "logs": [
                            {
                                "id": "log-1",
                                "date": "2026-11-16",
                                "activity": "Implementación módulo QA",
                                "hours": 6.5,
                                "modality": "hibrido",
                                "tutor": "Ing. Pérez",
                                "notes": "Avance validado",
                            }
                        ],
                        "weekly_journal": [
                            {
                                "id": "jrn-1",
                                "week_label": "Semana 1",
                                "what_i_did": "Integración",
                                "what_i_learned": "RLS y pruebas E2E",
                                "difficulties": "Ninguna",
                                "next_steps": "Documentar",
                            }
                        ],
                    },
                    "weekly_schedule": [
                        {
                            "id": "blk-1",
                            "day": "lun",
                            "start_time": "08:00",
                            "end_time": "10:00",
                            "title": "Arquitectura",
                            "tag": "cursada",
                            "room_or_note": "Aula 4",
                        }
                    ],
                }
            ),
        )
    )
    assert sw_res["ok"] is True
    assert sw_res["data"]["student_workspace"]["mode"] == "student"
    assert sw_res["data"]["student_workspace"]["internship"]["logs"][0]["hours"] == 6.5

    acc_res = json.loads(
        bridge.dispatch(
            "account.save",
            json.dumps(
                {
                    "id": "card-visa",
                    "name": "Visa Banco",
                    "icon": "credit",
                    "color": "#38BDF8",
                    "initial_cents": -150000,
                    "is_credit_card": True,
                    "credit_limit_cents": 1000000,
                    "closing_day": 24,
                    "due_day": 5,
                }
            ),
        )
    )
    assert acc_res["ok"] is True
    assert acc_res["data"]["account"]["is_credit_card"] is True
    assert acc_res["data"]["account"]["credit_limit_cents"] == 1000000

    loan_res = json.loads(
        bridge.dispatch(
            "treasury.config",
            json.dumps(
                {
                    "loans": [
                        {
                            "id": "loan-1",
                            "entity": "Banco Nación",
                            "principal_cents": 500000,
                            "annual_rate_pct": 42.5,
                            "monthly_payment_cents": 35000,
                            "remaining_balance_cents": 400000,
                            "total_installments": 24,
                            "remaining_installments": 18,
                            "estimated_end_date": "2028-05-01",
                            "account_id": "card-visa",
                            "notes": "Cuota fija",
                        }
                    ]
                }
            ),
        )
    )
    assert loan_res["ok"] is True

    reloaded = storage.load_command_state()
    validate_command_state(reloaded)
    assert reloaded["student_workspace"]["mode"] == "student"
    assert reloaded["treasury"]["loans"][0]["entity"] == "Banco Nación"

    css_text = (Path(__file__).resolve().parent.parent / "apps" / "strata" / "ui" / "aegis-adapter.css").read_text(encoding="utf-8")
    assert "grid-template-columns: auto minmax(0, 1fr) auto" in css_text


def test_growth_professional_workspace_persistence_and_polish_guards(sandbox_bridge) -> None:
    from core.schemas import validate_command_state
    storage, bridge = sandbox_bridge

    res_pro = json.loads(
        bridge.dispatch(
            "growth.student.save",
            json.dumps(
                {
                    "mode": "general",
                    "professional": {
                        "overtime_logs": [
                            {
                                "id": "ot-1",
                                "date": "2026-11-14",
                                "kind": "guardia",
                                "hours": 6.0,
                                "rate_note": "100% fin de semana",
                                "notes": "Despliegue release",
                            }
                        ],
                        "meetings_log": [
                            {
                                "id": "mt-1",
                                "date": "2026-11-12",
                                "person": "Tech Lead",
                                "topic": "Revisión Q4",
                                "feedback": "Buena autonomía",
                                "action_items": "Cerrar KPI de latencia",
                            }
                        ],
                        "okrs": [
                            {
                                "id": "okr-1",
                                "quarter": "2026-Q4",
                                "objective": "Reducir incidentes",
                                "key_result": "Bajar P1 < 2/mes",
                                "progress_pct": 75,
                            }
                        ],
                        "certifications": [
                            {
                                "id": "cert-1",
                                "title": "AWS Solutions Architect",
                                "provider": "AWS",
                                "target_date": "2026-12-20",
                                "done": False,
                            }
                        ],
                    },
                }
            ),
        )
    )
    assert res_pro["ok"] is True
    pro_ws = res_pro["data"]["student_workspace"]["professional"]
    assert pro_ws["overtime_logs"][0]["kind"] == "guardia"
    assert pro_ws["okrs"][0]["progress_pct"] == 75
    assert pro_ws["certifications"][0]["done"] is False

    reloaded = storage.load_command_state()
    validate_command_state(reloaded)
    assert reloaded["student_workspace"]["professional"]["meetings_log"][0]["person"] == "Tech Lead"

    # Rechazo de horas extras inválidas (>48h)
    bad_ot = json.loads(
        bridge.dispatch(
            "growth.student.save",
            json.dumps(
                {
                    "professional": {
                        "overtime_logs": [
                            {"id": "ot-bad", "date": "2026-11-14", "kind": "extra", "hours": 60}
                        ]
                    }
                }
            ),
        )
    )
    assert bad_ot["ok"] is False

    root = Path(__file__).resolve().parent.parent
    styles_css = (root / "ui" / "styles.css").read_text(encoding="utf-8")
    assert "padding: 10px 12px;" in styles_css
    assert "margin-top: 8px;" in styles_css

    tutorial_js = (root / "ui" / "js" / "modules" / "tutorial.js").read_text(encoding="utf-8")
    assert "behavior: 'instant', block:" in tutorial_js
    assert "id: 'fin-payslip'" in tutorial_js
    assert "id: 'fin-loans'" in tutorial_js

    treasury_js = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    assert "export function compute503020Allocation" in treasury_js
    assert "data-budget-503020-btn" in treasury_js
    assert "fin-section-out-head" in treasury_js and "fin-section-wrap" in treasury_js
    # Verificar que wallet (Panel Financiero) no monta fixedParts.loansCard duplicado
    wallet_slice = treasury_js[treasury_js.index("const refreshWallet = () => renderTreasuryModule"):]
    assert "fixedParts.loansCard" not in wallet_slice

    adapter_css = (root / "apps" / "strata" / "ui" / "aegis-adapter.css").read_text(encoding="utf-8")
    assert "@media (max-width: 1540px)" in adapter_css


def test_android_apk_package_and_read_only_assets() -> None:
    import zipfile

    root = Path(__file__).resolve().parent.parent
    manifest_xml = (root / "android_app" / "AndroidManifest.xml").read_text(encoding="utf-8")
    assert 'package="app.aegis.mobile"' in manifest_xml
    assert "android.permission.INTERNET" in manifest_xml

    main_java = (root / "android_app" / "src" / "app" / "aegis" / "mobile" / "MainActivity.java").read_text(encoding="utf-8")
    assert "appassets.androidplatform.net" in main_java
    assert "setAllowFileAccess(false)" in main_java

    apk_path = root / "dist" / "AEGIS_Mobile.apk"
    assert apk_path.is_file() and apk_path.stat().st_size > 50_000
    with zipfile.ZipFile(apk_path, "r") as zf:
        names = set(zf.namelist())
    for required in (
        "AndroidManifest.xml",
        "classes.dex",
        "resources.arsc",
        "assets/www/index.html",
        "assets/www/app.js",
        "assets/www/styles.css",
    ):
        assert required in names


def test_cloud_auth_snapshot_table_fallback_and_cloud_empty(monkeypatch, tmp_path: Path) -> None:
    import pytest
    from core.cloud_auth import AegisCloudManager, CloudAuthError
    from core.paths import AppPaths
    from core.storage import LocalJsonBackend

    paths = AppPaths.create(tmp_path)
    storage = LocalJsonBackend(paths=paths, clean_seed=False)
    storage.initialize()
    mgr = AegisCloudManager(storage=storage)

    fake_sess = {
        "user_id": "11111111-1111-1111-1111-111111111111",
        "access_token": "tok-123",
        "supabase_url": "https://example.supabase.co",
        "anon_key": "anon-key-test",
        "bucket": "aegis-cloud",
    }
    monkeypatch.setattr(mgr, "_require_storage_session", lambda: dict(fake_sess))
    stored_bundles: list[dict] = []

    def fake_table_req(sess, path_and_query, *, method="GET", body=None, prefer="return=representation"):
        if method == "POST":
            stored_bundles.append(body["bundle_json"])
            return []
        if stored_bundles:
            return [{"bundle_json": stored_bundles[-1]}]
        return []

    monkeypatch.setattr(mgr, "_snapshot_table_request", fake_table_req)
    monkeypatch.setattr(mgr, "_storage_upload_with_fallback", lambda *a, **kw: False)
    monkeypatch.setattr(mgr, "status", lambda: {"connected": True})

    res_push = mgr.push_snapshot()
    assert res_push.get("table_synced") is True
    assert res_push.get("storage_synced") is False
    assert len(stored_bundles) == 1

    res_pull = mgr.pull_snapshot()
    assert isinstance(res_pull.get("synced_at"), str) and res_pull["synced_at"]

    # Empty table + 404 bucket -> raises clean CloudAuthError('CLOUD_EMPTY') instead of HTTP 404
    stored_bundles.clear()

    def raise_404(*a, **kw):
        err = CloudAuthError("CLOUD_STORAGE_HTTP_404", "Bucket not found")
        err.http_status = 404
        raise err

    monkeypatch.setattr(mgr, "_storage_request", raise_404)
    with pytest.raises(CloudAuthError) as exc_info:
        mgr.pull_snapshot()
    assert exc_info.value.code == "CLOUD_EMPTY"


def test_bridge_cloud_sync_auto_nonblocking_and_student_directory(tmp_path: Path) -> None:
    import threading
    from core.bridge import AegisBridge
    from core.paths import AppPaths
    from core.storage import LocalJsonBackend
    from core.schemas import validate_command_state

    paths = AppPaths.create(tmp_path)
    storage = LocalJsonBackend(paths=paths, clean_seed=False)
    storage.initialize()
    bridge = AegisBridge(storage=storage)

    synced_evt = threading.Event()
    orig_status = bridge._cloud.status
    orig_push = bridge._cloud.push_snapshot
    bridge._cloud.status = lambda: {"connected": True, "user": {"id": "11111111-1111-1111-1111-111111111111"}}

    def fake_push():
        synced_evt.set()
        return {"table_synced": True}

    bridge._cloud.push_snapshot = fake_push
    try:
        resp = json.loads(bridge.dispatch("cloud.sync.auto", "{}"))
        assert resp["ok"] is True
        assert resp["data"]["queued"] is True
        assert synced_evt.wait(2.5)
    finally:
        bridge._cloud.status = orig_status
        bridge._cloud.push_snapshot = orig_push

    # Student directory validation + persistence via bridge
    payload = {
        "internship": {"goal_hours": 180, "logs": []},
        "weekly_schedule": [],
        "directory": [
            {
                "id": "dir-1",
                "name": "Dra. Lucía Gómez",
                "role": "tutor",
                "subject": "Práctica Profesional",
                "contact": "lucia@uni.edu",
                "notes": "Reunión martes 10:00",
            }
        ],
    }
    save_res = json.loads(bridge.dispatch("growth.student.save", json.dumps(payload)))
    assert save_res["ok"] is True
    cmd_state = storage.load_command_state()
    validate_command_state(cmd_state)
    saved_dir = cmd_state["student_workspace"]["directory"]
    assert len(saved_dir) == 1
    assert saved_dir[0]["name"] == "Dra. Lucía Gómez"
    assert saved_dir[0]["role"] == "tutor"


def test_separated_growth_views_debounce_focus_and_mobile_session_guards() -> None:
    root = Path(__file__).resolve().parent.parent
    command_js = (root / "ui" / "js" / "modules" / "command.js").read_text(encoding="utf-8")
    # Hoy y Enfoque must NOT mount Student Workspace; Espacio Estudiante Bento must exist cleanly
    assert "function buildStudentWorkspaceSection" not in command_js
    assert "buildStudentBentoWorkspace" in command_js
    assert "createProgressRingSvg" in command_js
    assert "data-student-directory" in command_js
    assert "data-student-bento" in command_js

    state_js = (root / "ui" / "js" / "state.js").read_text(encoding="utf-8")
    assert "scheduleDebouncedCloudSync" in state_js
    assert "'cloud.sync.auto'" in state_js

    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    assert "isTypingOrMenuActive" in app_js
    assert "callToggleSubApp" in app_js

    embed_py = (root / "apps" / "strata" / "embed.py").read_text(encoding="utf-8")
    assert "_last_injected_cloud_fp" in embed_py
    assert "def quickToggleAegis" in embed_py

    mobile_js = (root / "mobile_pwa" / "app.js").read_text(encoding="utf-8")
    assert "AEGIS_MOBILE_SESSION_V1" in mobile_js
    assert "refresh_token" in mobile_js
    assert "user_cloud_snapshots" in mobile_js


def test_insert_only_storage_fallback_without_upsert_and_fast_local_user(monkeypatch, tmp_path: Path) -> None:
    import base64
    from apps.strata.core.auth_supabase import SupabaseAuthProvider
    from apps.strata.core.secrets import write_secret
    from core.cloud_auth import AegisCloudManager, CloudAuthError
    from core.paths import AppPaths
    from core.storage import LocalJsonBackend

    paths = AppPaths.create(tmp_path)
    storage = LocalJsonBackend(paths=paths, clean_seed=False)
    storage.initialize()
    mgr = AegisCloudManager(storage=storage)

    fake_sess = {
        "user_id": "22222222-2222-2222-2222-222222222222",
        "token": "tok-abc",
        "url": "https://example.supabase.co",
        "key": "anon-key",
        "bucket": "aegis-cloud",
    }
    monkeypatch.setattr(mgr, "_require_storage_session", lambda: dict(fake_sess))

    uploaded: dict[str, bytes] = {}

    def fake_storage_req(sess, obj_path, *, method="GET", body=None, bucket_override=None, upsert=True):
        if method in ("POST", "PUT") and upsert:
            err = CloudAuthError("CLOUD_STORAGE_HTTP", "RLS blocked upsert (403)")
            err.http_status = 403
            raise err
        if method == "POST" and not upsert:
            if bucket_override != "strata-projects":
                err = CloudAuthError("CLOUD_STORAGE_HTTP", "Missing bucket")
                err.http_status = 404
                raise err
            if obj_path.endswith("/aegis_workspace.json") and "/snapshots/" not in obj_path:
                err = CloudAuthError("CLOUD_STORAGE_HTTP", "Already exists")
                err.http_status = 409
                raise err
            uploaded[obj_path] = body or b""
            return b'{"Key":"ok"}'
        if method == "GET" and obj_path in uploaded:
            return uploaded[obj_path]
        err = CloudAuthError("CLOUD_STORAGE_HTTP", "Not Found")
        err.http_status = 404
        raise err

    monkeypatch.setattr(mgr, "_storage_request", fake_storage_req)
    monkeypatch.setattr(
        mgr,
        "_storage_list_objects",
        lambda sess, bkt, prefix: (
            [{"name": k.split("/snapshots/", 1)[1]} for k in sorted(uploaded.keys(), reverse=True) if "/snapshots/" in k]
            if bkt == "strata-projects"
            else []
        ),
    )

    def table_404(*a, **kw):
        err = CloudAuthError("CLOUD_SNAPSHOT_HTTP", "404")
        err.http_status = 404
        raise err

    monkeypatch.setattr(mgr, "_snapshot_table_request", table_404)
    push_res = mgr.push_snapshot()
    assert push_res["storage_synced"] is True
    assert any("/snapshots/" in k and k.endswith("_aegis_workspace.json") for k in uploaded)

    pull_res = mgr.pull_snapshot()
    assert pull_res["synced_at"]

    # Verify fast_local_user decodes local JWT without hitting network
    payload_b64 = base64.urlsafe_b64encode(
        json.dumps({"sub": "22222222-2222-2222-2222-222222222222", "email": "fast@example.com"}).encode("utf-8")
    ).rstrip(b"=").decode("ascii")
    jwt_tok = f"hdr.{payload_b64}.sig"
    prov = SupabaseAuthProvider("https://example.supabase.co", "anon-key", directory=tmp_path / "accounts")
    write_secret(prov.path, {"access_token": jwt_tok, "user": {"id": "22222222-2222-2222-2222-222222222222", "email": "fast@example.com"}})
    monkeypatch.setattr(prov, "_request", lambda *a, **kw: (_ for _ in ()).throw(AssertionError("Network called in fast_local_user")))
    fast_u = prov.fast_local_user()
    assert fast_u is not None
    assert fast_u["id"] == "22222222-2222-2222-2222-222222222222"
    assert fast_u["email"] == "fast@example.com"


def test_five_new_themes_synced_and_finance_bento_architecture(tmp_path: Path) -> None:
    from core.schemas import FINANCE_LAYOUT_MODES_ENUM, THEMES_ENUM
    from core.bridge import AegisBridge
    from core.paths import AppPaths
    from core.storage import LocalJsonBackend
    import main as app_main

    new_themes = (
        "theme-midnight-cyan",
        "theme-slate-hybrid",
        "theme-arctic-frost",
        "theme-obsidian-gold",
        "theme-sand-mauve",
    )
    root = Path(__file__).resolve().parent.parent
    styles_css = (root / "ui" / "styles.css").read_text(encoding="utf-8")
    state_js = (root / "ui" / "js" / "state.js").read_text(encoding="utf-8")
    settings_js = (root / "ui" / "js" / "modules" / "settings.js").read_text(encoding="utf-8")
    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    strata_js = (root / "apps" / "strata" / "ui" / "aegis-adapter.js").read_text(encoding="utf-8")
    strata_css = (root / "apps" / "strata" / "ui" / "aegis-adapter.css").read_text(encoding="utf-8")
    strata_embed = (root / "apps" / "strata" / "embed.py").read_text(encoding="utf-8")
    treasury_js = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")

    for tid in new_themes:
        assert tid in THEMES_ENUM
        assert tid in app_main.THEME_CANVAS_COLORS
        assert tid in styles_css
        assert tid in state_js
        assert tid in settings_js
        assert tid in app_js
        assert tid in strata_js
        assert tid in strata_css
        assert tid in strata_embed

    assert FINANCE_LAYOUT_MODES_ENUM == ["bento", "executive", "terminal"]
    for bento_marker in (
        "buildFinanceBentoDashboard",
        "data-fin-bento-dashboard",
        "data-fin-bento-hero",
        "data-fin-bento-goals",
        "data-fin-bento-inflow",
        "data-fin-bento-503020",
        "data-fin-bento-radar",
        "data-fin-bento-costs",
        "data-fin-bento-expense-curve",
        "data-fin-bento-projected",
    ):
        assert bento_marker in treasury_js

    # Verify layout_mode normalizes cleanly to standard 'bento' (Ronda 22 single visual standard)
    paths = AppPaths.create(tmp_path)
    storage = LocalJsonBackend(paths=paths, clean_seed=False)
    storage.initialize()
    bridge = AegisBridge(storage=storage)
    boot = json.loads(bridge.bootstrap())
    assert boot["data"]["command_state"]["treasury"]["layout_mode"] == "bento"
    r_exec = json.loads(bridge.dispatch("treasury.config", json.dumps({"layout_mode": "executive"})))
    assert r_exec["ok"] is True
    assert r_exec["data"]["command_state"]["treasury"]["layout_mode"] == "bento"
    r_bento = json.loads(bridge.dispatch("treasury.config", json.dumps({"layout_mode": "bento"})))
    assert r_bento["ok"] is True
    assert r_bento["data"]["command_state"]["treasury"]["layout_mode"] == "bento"


def test_round2_light_themes_finance_bento_growth_foldables_hub_3d_and_strata_fast_switch(tmp_path: Path) -> None:
    import main as app_main

    root = PROJECT_ROOT
    styles_css = (root / "ui" / "styles.css").read_text(encoding="utf-8")
    state_js = (root / "ui" / "js" / "state.js").read_text(encoding="utf-8")
    dom_js = (root / "ui" / "js" / "dom.js").read_text(encoding="utf-8")
    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    treasury_js = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    fin_icons_js = (root / "ui" / "js" / "modules" / "finances" / "icons.js").read_text(encoding="utf-8")
    command_js = (root / "ui" / "js" / "modules" / "command.js").read_text(encoding="utf-8")
    tutorial_js = (root / "ui" / "js" / "modules" / "tutorial.js").read_text(encoding="utf-8")
    strata_css = (root / "apps" / "strata" / "ui" / "aegis-adapter.css").read_text(encoding="utf-8")
    strata_js = (root / "apps" / "strata" / "ui" / "aegis-adapter.js").read_text(encoding="utf-8")
    strata_embed = (root / "apps" / "strata" / "embed.py").read_text(encoding="utf-8")
    main_py = (root / "main.py").read_text(encoding="utf-8")

    # 1. Softened light themes across AEGIS & Strata (no pure white glare)
    light_ids = ("theme-daylight", "theme-sepia", "theme-slate-hybrid", "theme-arctic-frost", "theme-sand-mauve")
    for tid in light_ids:
        canvas_hex = app_main.THEME_CANVAS_COLORS.get(tid, "")
        assert canvas_hex and canvas_hex.upper() != "#FFFFFF"
    assert "--bg-canvas: #C6BEB0" in styles_css
    assert "--bg-canvas: #CBBC9F" in styles_css
    assert "--bg-canvas: #7D97B6" in styles_css
    assert "--bg-canvas: #B4C8DE" in styles_css
    assert "--bg-canvas: #C9BDB2" in styles_css
    assert "--bg-canvas: #BACFC2" in styles_css
    assert 'theme-sand-mauve' in strata_css

    # 2. Interactive Finance Bento + Movimientos subtab split
    assert "'movements'" in state_js and "Movimientos y Cuentas" in state_js
    assert "case 'maximize':" in fin_icons_js
    for marker in (
        "_selectedBentoChartId",
        "data-bento-expand",
        "openExpandedBentoModal",
        "is-chart-selected",
        "defaultFolded",
        "wallet_charts",
        "data-fin-goto-tab",
    ):
        assert marker in treasury_js
    assert ".fin-bento-expanded-modal" in styles_css
    assert ".fin-bento-card.is-chart-selected" in styles_css

    # 3. Growth foldable panels (Hoy y Enfoque + Estudiante)
    for marker in (
        "_collapsedGrowthPanels",
        "buildGrowthCollapsedStrip",
        "wrapGrowthFoldable",
        "data-growth-fold-btn",
        "growth_agenda",
        "stu_rings",
    ):
        assert marker in command_js
    assert ".growth-foldable-wrap" in styles_css
    assert ".growth-collapsed-strip" in styles_css

    # 4. Hub 3D icons & Bento header
    assert "export function hub3dIconSvg(" in dom_js
    assert "hub3dIconSvg" in app_js
    assert "data-hub-bento-header" in app_js
    assert "hub-tile-3d-stage" in app_js and ".hub-tile-3d-stage" in styles_css

    # 5. Tutorial theme-adaptive CSS + updated coverage
    assert "--help-pop-bg" in styles_css and "--accent-primary" in styles_css
    assert "growth-foldables" in tutorial_js and "fin-ledger" in tutorial_js

    # 6. Strata fast switch (no blocking HTTP call in fast_only) + 1x Ribbon + Atelier guard
    assert hasattr(SupabaseAuthProvider, "raw_access_token_fast")
    assert "fast_only=True" in strata_embed
    assert "_last_strata_theme_fp" in main_py
    assert "_strata_prefs_applied_once" in main_py
    assert 'open_sub_app("strata", activate_view=True' in main_py
    assert 'open_sub_app("strata", activate_view=False)' not in main_py
    assert "atelier-drawer-open" in strata_css and "atelier-drawer-open" in strata_js
    assert "#ribbon[data-active-tab=\"estructura\"] {\n  display: grid;" not in strata_css

    class _FastOnlyStubProvider:
        def current_user(self):
            raise AssertionError("fast_only must not invoke blocking current_user()")

        def raw_access_token_fast(self) -> str:
            return "tok_fast_123"

        def raw_access_token(self) -> str:
            raise AssertionError("fast_only must not invoke raw_access_token()")

    paths = AppPaths.create(tmp_path / "fast_cloud")
    storage = LocalJsonBackend(paths=paths, clean_seed=False)
    storage.initialize()
    mgr = AegisCloudManager(storage)
    mgr._create_provider = lambda: (_FastOnlyStubProvider(), {"provider": "supabase"})
    mgr._cached_user_ts = 1.0
    mgr._cached_user = {
        "id": "u-fast-1",
        "email": "fast@aegis.local",
        "name": "Fast User",
        "plan": "pro",
        "plan_tier": "pro",
        "avatar": "",
    }
    payload = mgr.get_strata_session_payload(fast_only=True)
    assert payload["authenticated"] is True
    assert payload["access_token"] == "tok_fast_123"
    assert payload["plan_tier"] == "pro"
    assert payload["user"]["email"] == "fast@aegis.local"


def test_round3_bento_os_structure_hub_redesign_church_tithe_and_strata_estructura(tmp_path: Path) -> None:
    root = PROJECT_ROOT
    state_js = (root / "ui" / "js" / "state.js").read_text(encoding="utf-8")
    dom_js = (root / "ui" / "js" / "dom.js").read_text(encoding="utf-8")
    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    profile_js = (root / "ui" / "js" / "components" / "profile-modal.js").read_text(encoding="utf-8")
    treasury_js = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    tutorial_js = (root / "ui" / "js" / "modules" / "tutorial.js").read_text(encoding="utf-8")
    styles_css = (root / "ui" / "styles.css").read_text(encoding="utf-8")
    strata_css = (root / "apps" / "strata" / "ui" / "aegis-adapter.css").read_text(encoding="utf-8")

    # 1. Global Bento OS structure toggle & App Bento Pill-Nav Bar
    assert "ui_layout" in state_js and "isBentoLayout" in state_js and "setUiLayout" in state_js
    assert "data-ui-layout-switch" in app_js and "buildAppBentoNavHeader" in app_js
    assert ".app-bento-nav-bar" in styles_css and "body.layout-bento #left-sidebar" in styles_css

    # 2. Redesigned symmetric 3-tier Hub + upgraded 3D SVG icons (no duplicate search/theme inside Hub body)
    assert "hub-v2-layout" in app_js and "hub-status-hero-card" in app_js and "hub-primary-modules-grid" in app_js
    assert "makeRadial" in dom_js
    assert ".hub-bento-shell.hub-v2-layout" in styles_css

    # 3. Church & Tithe (10%) conditional on operator.is_religious
    assert "requiresReligious: true" in state_js
    assert "data-profile-religious-toggle" in profile_js
    assert "data-fin-church-section" in treasury_js and "Diezmo (10%)" in treasury_js

    # 4. Tutorial & Strata Capas y Estructura 1x fit
    assert "hub-layout" in tutorial_js
    assert '#ribbon[data-active-tab="estructura"]' in strata_css

    # 5. Backend persistence for ui_layout & is_religious
    paths = AppPaths.create(tmp_path / "round3")
    storage = LocalJsonBackend(paths=paths, clean_seed=False)
    storage.initialize()
    bridge = AegisBridge(storage=storage)

    boot = json.loads(bridge.bootstrap())
    assert boot["data"]["config"]["ui_prefs"]["ui_layout"] == "bento"
    assert boot["data"]["command_state"]["operator"]["is_religious"] is False

    res_std = json.loads(bridge.dispatch("settings.update", json.dumps({"ui_prefs": {"ui_layout": "standard"}})))
    assert res_std["ok"] is True
    assert res_std["data"]["config"]["ui_prefs"]["ui_layout"] == "standard"

    res_rel = json.loads(bridge.dispatch("operator.update", json.dumps({"is_religious": True})))
    assert res_rel["ok"] is True
    assert res_rel["data"]["command_state"]["operator"]["is_religious"] is True


def test_round4_no_finance_duplicates_dark_light_bento_settings_and_3d_anims() -> None:
    root = Path(__file__).resolve().parents[1]
    styles_css = (root / "ui" / "styles.css").read_text(encoding="utf-8")
    strata_css = (root / "apps" / "strata" / "ui" / "aegis-adapter.css").read_text(encoding="utf-8")
    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    dom_js = (root / "ui" / "js" / "dom.js").read_text(encoding="utf-8")
    treasury_js = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    tutorial_js = (root / "ui" / "js" / "modules" / "tutorial.js").read_text(encoding="utf-8")

    # 1. Bento settings gear icon right next to profile chip
    assert 'data-bento-settings-btn' in app_js
    assert '.app-bento-settings-btn' in styles_css

    # 2. Purpose-accurate animated 3D Hub icons & animated Finance charts (Bento + B/C)
    assert 'hub-3d-anim-float' in dom_js and 'hub-3d-anim-spin' in dom_js and 'hub-3d-anim-pulse' in dom_js
    assert '@keyframes hub3dFloat' in styles_css and '@keyframes hub3dSpinSlow' in styles_css
    assert 'fin-donut-3d-svg' in treasury_js and 'fin-donut-seg-anim' in treasury_js
    assert '@keyframes finDonutSweep' in styles_css

    # 3. Darkened softened light themes across AEGIS & Strata
    for hex_val in ('#C6BEB0', '#CBBC9F', '#7D97B6', '#B4C8DE', '#C9BDB2', '#BACFC2'):
        assert hex_val in styles_css
    assert '--bg-desk: #C6BEB0' in strata_css and '--bg-desk: #CBBC9F' in strata_css

    # 4. Movements-exclusive split: no duplicate operational panels inside wallet layout branches
    assert "if (_activeFinanceTab === 'movements')" in treasury_js
    assert "if (layoutMode === 'bento') {" in treasury_js
    assert "if (layoutMode === 'executive') {" in treasury_js
    wallet_layouts_tail = treasury_js.split("if (layoutMode === 'bento') {")[1]
    for dup_id in ("id: 'wallet_ledger'", "id: 'wallet_wallets'", "id: 'wallet_recurring'", "id: 'wallet_installments'"):
        assert dup_id not in wallet_layouts_tail

    # 5. Tutorial Finance CRUD steps point to movements
    assert "__aegisNavigateToApp?.('finance', 'movements')" in tutorial_js


def test_round5_final_21_polish_and_stability(tmp_path: Path) -> None:
    root = PROJECT_ROOT
    styles_css = (root / "ui" / "styles.css").read_text(encoding="utf-8")
    strata_css = (root / "apps" / "strata" / "ui" / "aegis-adapter.css").read_text(encoding="utf-8")
    dom_js = (root / "ui" / "js" / "dom.js").read_text(encoding="utf-8")
    bridge_js = (root / "ui" / "js" / "bridge-client.js").read_text(encoding="utf-8")
    settings_js = (root / "ui" / "js" / "modules" / "settings.js").read_text(encoding="utf-8")
    profile_js = (root / "ui" / "js" / "components" / "profile-modal.js").read_text(encoding="utf-8")
    profiles_fin_js = (root / "ui" / "js" / "modules" / "finances" / "profiles.js").read_text(encoding="utf-8")
    treasury_js = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    radar_js = (root / "ui" / "js" / "components" / "radar.js").read_text(encoding="utf-8")
    command_js = (root / "ui" / "js" / "modules" / "command.js").read_text(encoding="utf-8")
    tutorial_js = (root / "ui" / "js" / "modules" / "tutorial.js").read_text(encoding="utf-8")
    goals_js = (root / "apps" / "strata" / "ui" / "goals.js").read_text(encoding="utf-8")
    mobile_js = (root / "mobile_pwa" / "app.js").read_text(encoding="utf-8")
    main_py = (root / "main.py").read_text(encoding="utf-8")
    auth_supa_py = (root / "apps" / "strata" / "core" / "auth_supabase.py").read_text(encoding="utf-8")
    cloud_py = (root / "core" / "cloud_auth.py").read_text(encoding="utf-8")
    iss_txt = (root / "installer" / "aegis_setup.iss").read_text(encoding="utf-8")
    installer_py = (root / "installer" / "build_installer.py").read_text(encoding="utf-8")

    # 1. Media crop + cloud media sanitization + cloud avatar sync
    assert "crop_data_url" in settings_js and "cloud.auth.update_profile" in settings_js
    assert "crop_data_url" in profile_js and "cloud.auth.update_profile" in profile_js
    assert r"\/media\/" in dom_js and "/media/" in bridge_js

    # 2. Settings 2-column appearance layout
    assert "settings-appearance-2col" in settings_js and ".settings-appearance-2col" in styles_css

    # 3. Tutorial fixes (modo profesional único sin RPG + privacidad + updated steps)
    assert '.topbar-search-btn, [data-topbar-privacy-btn="1"]' in tutorial_js
    assert "growth-habits" in tutorial_js and "growth-contacts" in tutorial_js

    # 4. In-place folding + no verbose banner + Donuts CSS fix + Help '?'
    assert ".fin-foldable-card-wrap.is-folded" in styles_css
    assert ".growth-foldable-wrap.is-folded" in styles_css
    assert "transform: rotate(-90deg)" not in styles_css.split("@keyframes finDonutSweep")[1].split("}")[0]
    assert "buildConsolidatedTreasurySnapshot" in profiles_fin_js
    assert "data-fin-adjust-balance" in treasury_js

    # 5. Radar balance scale fix + Growth habit month % & extracurricular + Pro work tools
    assert "Math.max(150, maxVal)" in radar_js
    assert "data-habit-month-chart" in command_js
    assert "data-extracurricular-card" in command_js
    assert "data-pro-space-card" in command_js

    # 6. Stability (no WA_OpaquePaintEvent on WebEngine parents), fast friends bundle & Strata streak
    assert "WA_OpaquePaintEvent" not in main_py
    assert "def fast_authenticated_session" in auth_supa_py
    assert "def friends_bundle" in cloud_py and "def update_profile_media" in cloud_py
    assert "visibilitychange" in goals_js
    assert "--bg-desk: #7D97B6" in strata_css

    # 7. Installer optional Strata & Mobile PWA carousel
    assert "Components: strata" in iss_txt and "/NOSTRATA" in installer_py
    assert "renderFinanceChartCarousel" in mobile_js and "habit_month_pct" in mobile_js

    # 8. Backend roundtrip for Growth extracurricular + pro schedule/contacts
    paths = AppPaths.create(tmp_path / "round5")
    storage = LocalJsonBackend(paths=paths, clean_seed=False)
    storage.initialize()
    bridge = AegisBridge(storage=storage)
    saved = json.loads(bridge.dispatch("growth.student.save", json.dumps({
        "extracurricular": {
            "goal_hours": 200,
            "categories": [{"id": "cat1", "name": "Taller", "max_hours": 50, "color": "#38BDF8"}],
            "logs": [{"id": "log1", "category_id": "cat1", "title": "Charla", "hours": 4, "date": "2026-11-17"}],
        },
        "professional": {
            "work_schedule": [{"id": "ws1", "day": "lun", "start_time": "09:00", "end_time": "13:00", "title": "Oficina", "modality": "oficina"}],
            "work_contacts": [{"id": "wc1", "name": "Ana", "role": "Gerente", "team": "Ops", "contact": "ana@test.com", "hours_note": "9-17"}],
        },
    })))
    assert saved["ok"] is True
    stu = saved["data"]["student_workspace"]
    assert stu["extracurricular"]["goal_hours"] == 200
    assert stu["extracurricular"]["logs"][0]["hours"] == 4
    assert stu["professional"]["work_schedule"][0]["title"] == "Oficina"
    assert stu["professional"]["work_contacts"][0]["name"] == "Ana"


def test_round6_fold_all_themes_media_and_contacts() -> None:
    root = PROJECT_ROOT
    styles_css = (root / "ui" / "styles.css").read_text(encoding="utf-8")
    strata_css = (root / "apps" / "strata" / "ui" / "aegis-adapter.css").read_text(encoding="utf-8")
    state_js = (root / "ui" / "js" / "state.js").read_text(encoding="utf-8")
    settings_js = (root / "ui" / "js" / "modules" / "settings.js").read_text(encoding="utf-8")
    treasury_js = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    command_js = (root / "ui" / "js" / "modules" / "command.js").read_text(encoding="utf-8")
    main_py = (root / "main.py").read_text(encoding="utf-8")
    schemas_py = (root / "core" / "schemas.py").read_text(encoding="utf-8")

    # 1. Ronda 22: bloques Bento planos con encabezado exterior (sin acordeones Plegar)
    assert "fin-section-out-head" in treasury_js
    assert "data-fin-collapse-all" not in treasury_js

    # 2. Cloud media interceptor + setMediaBaseUrl + settings avatar fallback
    assert 'root_dir / "accounts"' in main_py
    assert "setMediaBaseUrl(res.paths.media_base_url)" in state_js
    assert "resolveMediaSrc(op.avatar_data_url || user.avatar" in settings_js

    # 3. Full-width Settings appearance & Dark/Light split + 3 new themes
    assert "grid-column: 1 / -1;" in styles_css
    assert "data-settings-themes-split" in settings_js
    for tid in ("theme-mint-sage", "theme-noir-violet", "theme-forest-dark"):
        assert tid in schemas_py
        assert tid in main_py
        assert tid in state_js
        assert tid in settings_js
        assert tid in styles_css
        assert tid in strata_css

    # 4. Crisp HTML progress bars (no giant SVG text) + General Key Contacts
    assert "data-ec-bars" in command_js
    assert "data-general-contacts-card" in command_js


def test_round7_apex_beta1_installer_themes_prefs() -> None:
    root = PROJECT_ROOT
    styles_css = (root / "ui" / "styles.css").read_text(encoding="utf-8")
    strata_css = (root / "apps" / "strata" / "ui" / "aegis-adapter.css").read_text(encoding="utf-8")
    state_js = (root / "ui" / "js" / "state.js").read_text(encoding="utf-8")
    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    settings_js = (root / "ui" / "js" / "modules" / "settings.js").read_text(encoding="utf-8")
    index_html = (root / "ui" / "index.html").read_text(encoding="utf-8")
    main_py = (root / "main.py").read_text(encoding="utf-8")
    schemas_py = (root / "core" / "schemas.py").read_text(encoding="utf-8")
    bridge_py = (root / "core" / "bridge.py").read_text(encoding="utf-8")
    installer_py = (root / "installer" / "build_installer.py").read_text(encoding="utf-8")
    iss_txt = (root / "installer" / "aegis_setup.iss").read_text(encoding="utf-8")

    # 1. Rebrand Apex + Beta 1 Core Ag-47 (Silver)
    assert "Apex" in index_html and "CORE Ag-47" in index_html
    assert "CORE Ag-47" in app_js and "'APEX'" in app_js
    assert "Core Ag-47" in main_py

    # 2. Slate Aero Dark theme + theme-adaptive '?' popover + light theme contrast
    assert "theme-slate-hybrid-dark" in schemas_py
    assert "theme-slate-hybrid-dark" in main_py
    assert "theme-slate-hybrid-dark" in state_js
    assert "theme-slate-hybrid-dark" in settings_js
    assert "theme-slate-hybrid-dark" in styles_css
    assert "theme-slate-hybrid-dark" in strata_css
    assert "--help-pop-bg: var(--bg-elevated" in styles_css

    # 3. Anti-flicker (no transform in scroll/view animations) & working Scale/Density/Geometry
    assert "zoom: var(--ui-scale, 1);" in styles_css
    assert "body[data-corner-style]" in styles_css

    # 4. Prominent Christian/Faith toggle in Settings + Optional Strata/Wiki in Hub & Installer
    assert "data-settings-religious-toggle" in settings_js
    assert "promptInstallOptionalModule" in app_js and "is-module-disabled" in app_js
    assert "wiki_installed" in bridge_py and "no_wiki.flag" in bridge_py
    assert "_is_strata_installed" in main_py
    assert "EstimatedSize" in installer_py and "Uninstall_Apex.exe" in installer_py and "/NOWIKI" in installer_py
    assert 'Name: "wiki"' in iss_txt


def test_round8_strata_3d_logos_and_light_contrast(tmp_path: Path) -> None:
    root = PROJECT_ROOT
    bridge_js = (root / "ui" / "js" / "bridge-client.js").read_text(encoding="utf-8")
    dom_js = (root / "ui" / "js" / "dom.js").read_text(encoding="utf-8")
    styles_css = (root / "ui" / "styles.css").read_text(encoding="utf-8")
    main_py = (root / "main.py").read_text(encoding="utf-8")
    bridge_py = (root / "core" / "bridge.py").read_text(encoding="utf-8")
    icon_gen_py = (root / "core" / "icon_gen.py").read_text(encoding="utf-8")
    strata_icon_py = (root / "core" / "strata_icon.py").read_text(encoding="utf-8")

    # 1. Strata launch & preload pass callback 'cb' to QWebChannel slots (no 15s timeout hang)
    assert "b.open_sub_app(String(appId || ''), cb)" in bridge_js
    assert "b.preload_sub_app(String(appId || ''), cb)" in bridge_js
    assert "b.run_sub_app_tutorial(String(appId || ''), Number(startStep || 0), cb)" in bridge_js

    # 2. PyInstaller --onedir Strata detection checks ui/index.html in addition to embed.py
    assert '"ui" / "index.html"' in main_py
    assert '"ui/index.html"' in bridge_py

    # 3. 3D logos for Apex Core [O-8] app icon, .strata files, and in-app SVG emblems
    assert "STRATA_DOC_ICO_V3" in strata_icon_py
    assert "Core [O-8]" in icon_gen_py or "Core [O-8]" in main_py
    assert "Apex Core [O-8]" in dom_js
    from core.strata_icon import ensure_strata_doc_icon

    ico_path = ensure_strata_doc_icon(tmp_path / "strata_doc.ico")
    assert ico_path.exists() and ico_path.stat().st_size > 500

    # 4. Light theme matte darkening + Slate Hybrid foldable bar contrast fix
    assert "body.theme-slate-hybrid .fin-foldable-bar .fin-foldable-bar-title {\n  color: var(--text-primary);" in styles_css
    assert "--accent-primary: #0284C7;" in styles_css


def test_round9_polish_stability_crop_logros_themes() -> None:
    root = PROJECT_ROOT
    main_py = (root / "main.py").read_text(encoding="utf-8")
    embed_py = (root / "apps" / "strata" / "embed.py").read_text(encoding="utf-8")
    bridge_py = (root / "core" / "bridge.py").read_text(encoding="utf-8")
    installer_py = (root / "installer" / "build_installer.py").read_text(encoding="utf-8")
    styles_css = (root / "ui" / "styles.css").read_text(encoding="utf-8")
    strata_css = (root / "apps" / "strata" / "ui" / "aegis-adapter.css").read_text(encoding="utf-8")
    strata_html = (root / "apps" / "strata" / "ui" / "index.html").read_text(encoding="utf-8")
    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    dom_js = (root / "ui" / "js" / "dom.js").read_text(encoding="utf-8")
    state_js = (root / "ui" / "js" / "state.js").read_text(encoding="utf-8")
    tutorial_js = (root / "ui" / "js" / "modules" / "tutorial.js").read_text(encoding="utf-8")
    profile_js = (root / "ui" / "js" / "components" / "profile-modal.js").read_text(encoding="utf-8")

    # 1. Anti-flicker & smooth scroll across Apex & Strata
    display_prefs_py = (root / "core" / "display_prefs.py").read_text(encoding="utf-8")
    assert '"Vulkan"' in display_prefs_py and "build_chromium_flags" in main_py
    assert "WA_OpaquePaintEvent" not in embed_py
    assert "overscroll-behavior: contain;" in styles_css
    assert "backdrop-filter: none !important;" in strata_css

    # 2. Ornate Victorian & per-theme architectural differences + modern Strata Bento start
    assert "body.theme-victorian .hub-app-tile-clean::after" in styles_css
    assert "body.theme-noir-violet .hub-app-tile-clean" in styles_css
    assert "Apex · Core Ag-47" in strata_html
    assert "Hub Apex" in embed_py

    # 3. 3D sculpted achievements & expanded catalog (20 achievements) + richer 3D Hub motion
    assert "aegis-medal-3d" in dom_js and "apex_polymath" in dom_js
    assert "apex_polymath" in state_js and "finance_fortress" in state_js and "study_scholar" in state_js
    assert "profile-logros-summary-card" in profile_js and "profile-logros-summary-card" in styles_css
    assert "translate3d" in styles_css

    # 4. Tutorial hitbox accuracy & theme adaptation
    assert "measureElementSpotlightRect" in tutorial_js
    assert ".aegis-spotlight-track-btn.is-active" in styles_css

    # 5. Banner crop CORS/taint fix & real physical optional Wiki/Strata installer omission
    assert "def read_media_crop_data_url" in bridge_py
    assert "callReadMediaCropDataUrl" in app_js
    assert "applyCroppedMediaToDraft" in profile_js
    assert "if (store.paths?.wiki_installed === false)" in app_js
    assert "!installWiki" in installer_py and "compile_windows_setup_exe(None" in installer_py and "SetupSourcePath" in installer_py


def test_round10_phase1_stability_contrast_media_friends_and_budget(tmp_path: Path, monkeypatch) -> None:
    import base64

    root = PROJECT_ROOT
    main_py = (root / "main.py").read_text(encoding="utf-8")
    embed_py = (root / "apps" / "strata" / "embed.py").read_text(encoding="utf-8")
    styles_css = (root / "ui" / "styles.css").read_text(encoding="utf-8")
    strata_css = (root / "apps" / "strata" / "ui" / "aegis-adapter.css").read_text(encoding="utf-8")
    tutorial_js = (root / "ui" / "js" / "modules" / "tutorial.js").read_text(encoding="utf-8")
    command_js = (root / "ui" / "js" / "modules" / "command.js").read_text(encoding="utf-8")
    treasury_js = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    pwa_js = (root / "mobile_pwa" / "app.js").read_text(encoding="utf-8")
    sw_js = (root / "mobile_pwa" / "service-worker.js").read_text(encoding="utf-8")
    android_java = (root / "android_app" / "src" / "app" / "aegis" / "mobile" / "MainActivity.java").read_text(encoding="utf-8")

    # 1. Zero flicker QtWebEngine flags, palette sync & no translateZ(0) on scroll containers
    display_prefs_py = (root / "core" / "display_prefs.py").read_text(encoding="utf-8")
    assert "DirectCompositionVideoOverlays" in display_prefs_py
    assert "--disable-direct-composition" in display_prefs_py
    assert "build_chromium_flags" in main_py
    assert "QPalette" in embed_py
    assert ".view-scroll,\n.editorial-scroll {\n  transform: translateZ(0);" not in styles_css

    # 2. Slate Hybrid / Arctic Frost navy hero & light contrast + help popover padding
    assert "body.theme-slate-hybrid .hub-status-hero-card" in styles_css
    assert "body.theme-arctic-frost .fin-bento-hero-card" in styles_css
    assert ".fin-bento-card:not(.fin-bento-hero-card)" in styles_css
    assert ".aegis-help-popover .aegis-help-pop-example" in styles_css
    assert "padding: 10px 12px !important;" in styles_css

    # 3. Strata topbar no clipping on Diccionario / Colab
    assert "min-width: max-content" in strata_css
    assert "@media (max-width: 1220px)" in strata_css

    # 4. Tutorial step 5/5b (Hábitos & Contactos), Finanzas 50/30/20 + Loans dedup
    assert "id: 'growth-habits'" in tutorial_js
    assert "id: 'growth-contacts'" in tutorial_js
    assert "growth-contacts" in tutorial_js
    assert "renderContactsModule" in command_js and "renderHabitsModule" in command_js
    assert "const apply503020Rule = async ()" in treasury_js
    assert "return { chartsNode, installmentsCard, recurringCard };" in treasury_js
    assert "{ id: 'obl_loans'" in treasury_js

    # 5. Mobile PWA / Android SPA 404 fallback & session persistence
    assert "aegis-mobile-pwa-v2" in sw_js
    assert "AEGIS_MOBILE_DATA_V1" in pwa_js
    assert "www/index.html" in android_java

    # 6. Behavioral check: AegisBridge._collect_bootstrap_data self-heals rel_path media -> base64 & clears missing
    paths = AppPaths.create(tmp_path / "app_data")
    storage = LocalJsonBackend(paths=paths)
    storage.initialize()
    from PySide6.QtCore import QBuffer, QIODevice
    from PySide6.QtGui import QImage

    img = QImage(4, 4, QImage.Format.Format_RGBA8888)
    img.fill(0xFF1B365D)
    buf = QBuffer()
    buf.open(QIODevice.OpenModeFlag.WriteOnly)
    img.save(buf, "PNG")
    tiny_png = bytes(buf.data())
    media_rel = "data/media/avatar_test.png"
    media_abs = paths.base_dir / media_rel
    media_abs.parent.mkdir(parents=True, exist_ok=True)
    media_abs.write_bytes(tiny_png)

    state = storage.load_command_state()
    state["operator"]["avatar_data_url"] = media_rel
    state["operator"]["banner_data_url"] = "data/media/missing_banner.png"
    storage.save_command_state(state)

    bridge = AegisBridge(storage=storage)
    boot_data = bridge._collect_bootstrap_data()
    op_boot = boot_data["command_state"]["operator"]
    assert op_boot["avatar_data_url"].startswith("data:image/"), op_boot["avatar_data_url"][:32]
    assert op_boot["banner_data_url"] == ""

    # 7. Behavioral check: cloud_auth wraps AuthError/non-ValueError as CloudAuthError & falls back on RPC 404
    class _FakeAuthError(Exception):
        pass

    class _ExpiredProvider(_StubAuthProvider):
        def fast_authenticated_session(self):
            raise _FakeAuthError("Sesión expirada")

        def authenticated_session(self):
            raise _FakeAuthError("Sesión expirada")

    mgr_expired = AegisCloudManager(storage=storage, provider_factory=lambda _d, _cfg: _ExpiredProvider())
    with pytest.raises(CloudAuthError) as exc_info:
        mgr_expired._require_storage_session()
    assert exc_info.value.code == "CLOUD_AUTH_REQUIRED"

    class _Rpc404Provider(_StubAuthProvider):
        url = "https://example.supabase.co"
        key = "anon-key"

        def fast_authenticated_session(self):
            return ({"id": "user-123", "email": "kaiden@example.com"}, "tok-xyz")

        def authenticated_session(self):
            return ({"id": "user-123", "email": "kaiden@example.com"}, "tok-xyz")

    mgr_fb = AegisCloudManager(
        storage=storage,
        provider_factory=lambda _d, _cfg: _Rpc404Provider(),
    )

    def _mock_rest(url, key, token, endpoint, *, method="GET", body=None):
        _ = url, key, token, method, body
        if "aegis_friends_rpc" in endpoint:
            err = CloudAuthError("REST_404", "PGRST202 Could not find the function public.aegis_friends_rpc")
            err.http_status = 404
            raise err
        return []

    monkeypatch.setattr(mgr_fb, "_rest_request", _mock_rest)
    monkeypatch.setattr(mgr_fb, "_storage_request", lambda *a, **kw: None)
    monkeypatch.setattr(mgr_fb, "_storage_upload_with_fallback", lambda *a, **kw: None)

    snap = mgr_fb.friends_snapshot()
    assert snap["my_code"].startswith("#APEX-")
    req_state = mgr_fb.friends_request("#AEGIS-TEST99")
    assert len(req_state["outgoing_requests"]) == 1


def test_round11_phase2_kinetic_themes_dock_atlas_wiki_strata_mobile(tmp_path: Path) -> None:
    root = PROJECT_ROOT
    from core.schemas import THEMES_ENUM, VALID_THEMES

    # 1. Backend schemas & bridge round-trip for Toolnova Cyber, Nexora Sapphire, and Dock layout
    assert "theme-toolnova" in VALID_THEMES and "theme-nexora" in VALID_THEMES
    assert "theme-toolnova" in THEMES_ENUM and "theme-nexora" in THEMES_ENUM

    paths = AppPaths.create(tmp_path / "phase2_data")
    storage = LocalJsonBackend(paths=paths)
    storage.initialize()
    bridge = AegisBridge(storage=storage)

    for tid in ("theme-toolnova", "theme-nexora"):
        res_t = json.loads(bridge.dispatch("settings.update", json.dumps({"theme": tid})))
        assert res_t["ok"] is True and res_t["data"]["config"]["theme"] == tid

    res_dock = json.loads(bridge.dispatch("settings.update", json.dumps({"ui_prefs": {"ui_layout": "dock"}})))
    assert res_dock["ok"] is True and res_dock["data"]["config"]["ui_prefs"]["ui_layout"] == "dock"

    # 2. 3D micro-physics, SVG CSSOM fix, SAO Selector, Dual Hub, Game Achievements & Unique Theme Architectures
    dom_js = (root / "ui" / "js" / "dom.js").read_text(encoding="utf-8")
    kinetics_js = (root / "ui" / "js" / "components" / "kinetics.js").read_text(encoding="utf-8")
    styles_css = (root / "ui" / "styles.css").read_text(encoding="utf-8")
    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    settings_js = (root / "ui" / "js" / "modules" / "settings.js").read_text(encoding="utf-8")
    profile_modal_js = (root / "ui" / "js" / "components" / "profile-modal.js").read_text(encoding="utf-8")
    state_js = (root / "ui" / "js" / "state.js").read_text(encoding="utf-8")

    assert "export function area3dIconSvg(" in dom_js and "export function layout3dIconSvg(" in dom_js
    assert "aegis-micro-ico" in dom_js and "el.style.setProperty" in dom_js
    assert "ico3d-coin-spin" in dom_js and "ico3d-book-flip" in dom_js and "ico3d-hourglass-turn" in dom_js
    assert "export function attachInteractive3dTilt(" in kinetics_js and "export function mountParticleMorph(" in kinetics_js
    assert "setProperty('--tilt-rx'" not in kinetics_js and "animateCountUpTree" in kinetics_js
    for theme_cls in ("body.theme-victorian", "body.theme-synthwave", "body.theme-sepia", "body.theme-toolnova", "body.theme-nexora"):
        assert theme_cls in styles_css
    assert "--theme-card-border-style" in styles_css and "--theme-corner-ornament" in styles_css
    assert "transform-box: fill-box !important" in styles_css and "body.theme-slate-hybrid #os-topbar" in styles_css
    assert "hub-command-banner" in app_js and "hub-primary-modules-grid" in app_js and "hub-tile-quick-strip" in app_js
    assert "data-hub-dock-workspace" in app_js and "hub-dock-ops-grid" in app_js and "floating-capsule-dock" in app_js
    assert "aegis-layout-3d-capsule" in app_js and "is-sao-orb-trigger" in app_js
    assert "topbar-o2-core-btn" not in app_js and "aegis-more-views-btn" not in app_js
    assert "data-sao-cat" in settings_js and "data-settings-themes-split" in settings_js
    assert "GAMERSCORE" in profile_modal_js and "logros-rarity-strip" in profile_modal_js and "logros-next-spotlight" in profile_modal_js
    assert "codex-atlas" not in state_js and "mode: 'media'" in state_js

    # 3. Wiki 5 views (without Atlas) + Split Inspector + Timeline + Media & Culture Tracker + Strata Bento + Mobile PWA
    codex_js = (root / "ui" / "js" / "modules" / "codex.js").read_text(encoding="utf-8")
    atlas_js = (root / "ui" / "js" / "modules" / "atlas.js").read_text(encoding="utf-8")
    world_map_js = (root / "ui" / "js" / "modules" / "world-map-data.js").read_text(encoding="utf-8")
    strata_html = (root / "apps" / "strata" / "ui" / "index.html").read_text(encoding="utf-8")
    strata_home_js = (root / "apps" / "strata" / "ui" / "home125.js").read_text(encoding="utf-8")
    pwa_js = (root / "mobile_pwa" / "app.js").read_text(encoding="utf-8")

    assert "buildWikiAtlasHeader" in codex_js and "wiki-split-layout" in codex_js and "viewMode === 'timeline'" in codex_js
    assert "export function renderAtlasModule(" in atlas_js and "loadMediaTrackerItems" in atlas_js and "data-media-tracker" in atlas_js
    assert "export const WORLD_COUNTRIES" in world_map_js and len(world_map_js) > 50000
    assert "strata-bento-top-grid" in strata_html and "strata-bento-home" in strata_html
    assert "strata-lamp-canvas" not in strata_html and "mountDeskLampParticles" not in strata_home_js
    assert "renderOverviewView" in pwa_js and "renderHabitsCompletionChart" in pwa_js and "bottom-nav-5" in pwa_js

    res_atlas = json.loads(bridge.fetch_market_data(json.dumps({"kind": "atlas_search", "query": "Madrid", "offline_only": True})))
    assert res_atlas["ok"] is True and len(res_atlas["data"]["results"]) >= 1
    assert any("Madrid" in str(r.get("name", "")) for r in res_atlas["data"]["results"])


def test_round12_dock_orb_habits_contacts_games_gacha_timeline(tmp_path: Path) -> None:
    root = PROJECT_ROOT
    help_js = (root / "ui" / "js" / "components" / "help.js").read_text(encoding="utf-8")
    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    state_js = (root / "ui" / "js" / "state.js").read_text(encoding="utf-8")
    command_js = (root / "ui" / "js" / "modules" / "command.js").read_text(encoding="utf-8")
    treasury_js = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    codex_js = (root / "ui" / "js" / "modules" / "codex.js").read_text(encoding="utf-8")
    atlas_js = (root / "ui" / "js" / "modules" / "atlas.js").read_text(encoding="utf-8")
    profile_modal_js = (root / "ui" / "js" / "components" / "profile-modal.js").read_text(encoding="utf-8")
    styles_css = (root / "ui" / "styles.css").read_text(encoding="utf-8")
    bridge_py = (root / "core" / "bridge.py").read_text(encoding="utf-8")

    # 1. Hover tooltips on layout & non-blocking theme orb + Dock profile orb & expand
    assert "export function attachHelpTooltip(" in help_js
    assert "makeLayoutBtn('bento'" in app_js and "openThemeQuickMenu" in app_js and "_suppressLayoutHelpUntil" in app_js
    assert "dock-profile-orb-btn" in app_js and "toggleDockProfilePopover" in app_js and "data-dock-profile-expand" in app_js
    assert "is-dock-topbar" in app_js and "#os-topbar.is-dock-topbar" in styles_css

    # 2. Compact achievement badges + hidden hub scrollbar
    assert "medalSvg(item.id, 32" in profile_modal_js
    assert "scrollbar-width: none" in styles_css

    # 3. Growth: dedicated Habits & Charts window + Contacts directory with user categories & birthdays
    assert "id: 'habits'" in state_js and "id: 'growth-contacts'" in state_js and "id: 'growth-workspace'" not in state_js
    assert "data-habits-window" in command_js and "data-habits-14d-chart" in command_js
    assert "data-contacts-view" in command_js and "data-contacts-add-cat" in command_js and "daysUntilBirthday" in command_js

    # 4. Video games (version + hideable slider) — Gacha retired in Oxygen final polish
    assert "game:" in atlas_js
    assert "data-media-game-slider" in atlas_js and "data-media-hide-bar" in atlas_js
    assert "data-gacha-hub" not in atlas_js

    # 5. Finanzas + Movimiento rápido & Wiki Year + Chronological Timeline view pill
    assert "data-fin-quick-tx" in treasury_js
    assert "id: 'codex-timeline'" in state_js
    assert "data-wiki-year-input" in codex_js and "parseChronoYear" in codex_js

    # Backend Gacha API validation rejects invalid code cleanly
    paths = AppPaths.create(tmp_path / "r12_data")
    storage = LocalJsonBackend(paths=paths)
    storage.initialize()
    bridge = AegisBridge(storage=storage)
    bad_gacha = json.loads(bridge.fetch_market_data(json.dumps({"kind": "gacha_info", "game": "unknown_x"})))
    assert bad_gacha["ok"] is False


def test_round13_fixes_gacha_es_posters_tree_vertical_birthdays_and_folds() -> None:
    root = PROJECT_ROOT
    schemas_py = (root / "core" / "schemas.py").read_text(encoding="utf-8")
    bridge_py = (root / "core" / "bridge.py").read_text(encoding="utf-8")
    state_js = (root / "ui" / "js" / "state.js").read_text(encoding="utf-8")
    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    dom_js = (root / "ui" / "js" / "dom.js").read_text(encoding="utf-8")
    help_js = (root / "ui" / "js" / "components" / "help.js").read_text(encoding="utf-8")
    profile_js = (root / "ui" / "js" / "components" / "profile-modal.js").read_text(encoding="utf-8")
    command_js = (root / "ui" / "js" / "modules" / "command.js").read_text(encoding="utf-8")
    atlas_js = (root / "ui" / "js" / "modules" / "atlas.js").read_text(encoding="utf-8")
    tutorial_js = (root / "ui" / "js" / "modules" / "tutorial.js").read_text(encoding="utf-8")
    styles_css = (root / "ui" / "styles.css").read_text(encoding="utf-8")

    # 1. Non-blocking hover tooltip + APEX vNext minimalist topbar + Dock popover (Logros instead of O-8) + maximize icon
    assert "620" in help_js and ".aegis-help-popover:not(.is-locked)" in styles_css
    assert "vnext-brand-wordmark" in app_js and "vnext-topbar-sync-chip" in app_js
    assert "O₂ [O-8]" not in app_js and "getGeneralAppStreakDays()" in app_js
    assert "maximize:" in dom_js and "padding: 0 11px;" in styles_css
    assert "SAO" not in tutorial_js

    # 2. CSS Brace balance & Vertical Goal Tree fix + Zero #viewport:has() flicker
    assert "#viewport:has(" not in styles_css
    assert "Corregido" in styles_css or "sin llave huérfana" in styles_css
    depth = 0
    for ln in styles_css.splitlines():
        depth += ln.count("{") - ln.count("}")
        assert depth >= 0
    assert depth == 0

    # 3. Video games & Entertainment Collapsibles + 4pack charts + no 'null' (Gacha retired)
    assert '"show_gacha"' in schemas_py
    assert '"image_proxy"' in bridge_py and "_download_image_as_data_url" in bridge_py
    assert "Entretenimiento" in state_js and "isGachaPlayerEnabled" not in state_js
    assert "data-profile-gacha-toggle" not in profile_js
    assert "wrapFoldable" in atlas_js and "is-4pack" in atlas_js and "filter(Boolean)" in atlas_js

    # 4. Habits single CTA + Calendar Contact Birthdays sync
    assert "hideAddBtn" in command_js and "data-cal-bday-chip" in command_js and "loadContactsDirectory" in command_js


def test_round14_quick_bugfixes() -> None:
    root = PROJECT_ROOT
    bridge_py = (root / "core" / "bridge.py").read_text(encoding="utf-8")
    help_js = (root / "ui" / "js" / "components" / "help.js").read_text(encoding="utf-8")
    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    treasury_js = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    command_js = (root / "ui" / "js" / "modules" / "command.js").read_text(encoding="utf-8")
    atlas_js = (root / "ui" / "js" / "modules" / "atlas.js").read_text(encoding="utf-8")
    styles_css = (root / "ui" / "styles.css").read_text(encoding="utf-8")

    # 1. Theme quick menu stops propagation + layout tooltip suppressed after switch
    assert "vnext-theme-tab-btn" in app_js and "ev.stopPropagation()" in app_js
    assert "canShow" in help_js and "pointerdown" in help_js

    # 2. Timeline pill active state separated from codex default
    assert "v.id === 'codex-timeline'" in app_js and "viewMode !== 'timeline'" in app_js

    # 3. Treasury kinetics & CSS animations
    assert "animateCountUpTree" in treasury_js and "attachLiveTelemetryEffects" in treasury_js
    assert "@keyframes finBarRise" in styles_css

    # 4. Dedicated Habit modal & categories separated from Hoy y Enfoque
    assert "export function openHabitModal" in command_js and "aegis_habit_categories_v1" in command_js
    assert "data-habits-cat-tabs" in command_js

    # 5. Atlas scroll preservation, editable categories/types, genre selector + 5th chart
    assert "prevScrollTop = stage.scrollTop" in atlas_js
    assert "openKindManagerModal" in atlas_js and "data-media-edit-kinds" in atlas_js
    assert "data-media-genre-filter" in atlas_js and "Distribución por Género" in atlas_js
    assert "_cache_lock" in bridge_py and "threading.Lock()" in bridge_py


def test_round15_oxygen_final_fixes(tmp_path: Path) -> None:
    root = PROJECT_ROOT
    main_py = (root / "main.py").read_text(encoding="utf-8")
    kinetics_js = (root / "ui" / "js" / "components" / "kinetics.js").read_text(encoding="utf-8")
    missions_js = (root / "ui" / "js" / "modules" / "missions.js").read_text(encoding="utf-8")
    atlas_js = (root / "ui" / "js" / "modules" / "atlas.js").read_text(encoding="utf-8")
    tutorial_js = (root / "ui" / "js" / "modules" / "tutorial.js").read_text(encoding="utf-8")
    styles_css = (root / "ui" / "styles.css").read_text(encoding="utf-8")

    # 1. Persistent QtWebEngine localStorage profile + static stable kinetics (0 idle rAF) + anti-flicker CSS
    assert "setPersistentStoragePath" in main_py
    assert "animateNumberElement" in kinetics_js and "hoverRaf" in kinetics_js
    assert "renderCanvasContent(false)" in missions_js
    assert "steps(6)" not in styles_css and "body.is-reactive-update *" in styles_css

    # 2. Gacha completely retired + Oxygen tutorial updated
    assert "GACHA_PRESETS" not in atlas_js and "Gacha" not in tutorial_js
    assert "Apex Core Silver" in tutorial_js and "Línea de Tiempo" in tutorial_js

    # 3. Backend media.sync persists deletions & empty catalog across reload
    paths = AppPaths.create(tmp_path / "r15_media")
    storage = LocalJsonBackend(paths=paths)
    storage.initialize()
    bridge = AegisBridge(storage=storage)
    res = json.loads(
        bridge.dispatch(
            "media.sync",
            json.dumps({
                "media_tracker": {
                    "initialized": True,
                    "items": [],
                    "platforms": ["Cine"],
                    "genres": ["Ciencia Ficción"],
                    "custom_kinds": {},
                }
            }),
        )
    )
    assert res["ok"] is True
    reloaded = LocalJsonBackend(paths=paths).load_command_state()
    assert reloaded["media_tracker"]["initialized"] is True
    assert reloaded["media_tracker"]["items"] == []


def test_round16_ui_redesign_charts_perf(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import time
    from datetime import datetime, timezone
    from PySide6.QtCore import QEventLoop, QTimer
    from core.bridge import MarketDataService

    root = PROJECT_ROOT
    paths = AppPaths.create(tmp_path / "r16_market")
    storage = LocalJsonBackend(paths=paths)
    storage.initialize()

    # 1. prefer_cache_ttl returns cached payload immediately without network
    mds = MarketDataService(storage)
    cached_payload = {"blue": {"buy": 1100.0, "sell": 1150.0}}
    fresh_stamp = datetime.now(timezone.utc).isoformat()
    mds._save_cache_entry("dollars", cached_payload, fresh_stamp)

    def _boom(*_a, **_kw):
        raise AssertionError("Network should not be called when prefer_cache_ttl cache is fresh")

    monkeypatch.setattr(mds, "_fetch_live", _boom)
    res_ttl = mds.fetch({"kind": "dollars", "prefer_cache_ttl": 600})
    assert res_ttl["cached"] is True
    assert res_ttl["blue"] == cached_payload["blue"]

    # 2. Async signal fetch_market_data_async emits marketDataResult
    app = QApplication.instance() or QApplication([])
    bridge = AegisBridge(storage=storage)
    bridge._market._save_cache_entry("dollars", cached_payload, fresh_stamp)
    monkeypatch.setattr(bridge._market, "_fetch_live", _boom)
    received: list[tuple[str, dict]] = []
    loop = QEventLoop()

    def _on_result(req_id: str, raw: str) -> None:
        received.append((req_id, json.loads(raw)))
        loop.quit()

    bridge.marketDataResult.connect(_on_result)
    bridge.fetch_market_data_async("req_test_1", json.dumps({"kind": "dollars", "prefer_cache_ttl": 600}))
    QTimer.singleShot(3000, loop.quit)
    t0 = time.perf_counter()
    loop.exec()
    assert time.perf_counter() - t0 < 2.5
    assert len(received) == 1
    assert received[0][0] == "req_test_1"
    assert received[0][1]["ok"] is True
    assert received[0][1]["data"]["blue"] == cached_payload["blue"]

    # 3. Color themes chart palettes, fixed donut dasharray, and structural classes
    chart_themes_js = (root / "ui" / "js" / "modules" / "finances" / "chart-themes.js").read_text(encoding="utf-8")
    treasury_js = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    atlas_js = (root / "ui" / "js" / "modules" / "atlas.js").read_text(encoding="utf-8")
    codex_js = (root / "ui" / "js" / "modules" / "codex.js").read_text(encoding="utf-8")
    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    radar_js = (root / "ui" / "js" / "components" / "radar.js").read_text(encoding="utf-8")
    styles_css = (root / "ui" / "styles.css").read_text(encoding="utf-8")

    for color_tid in (
        "theme-victorian",
        "theme-synthwave",
        "theme-aurora",
        "theme-toolnova",
        "theme-nexora",
        "theme-midnight-cyan",
        "theme-noir-violet",
        "theme-forest-dark",
    ):
        assert color_tid in chart_themes_js
        assert f"body.{color_tid} .fin-chart-card" in styles_css

    assert "resolveChartCategoryColor" in treasury_js
    assert "fin-bento-findexa-grid" in treasury_js
    assert "fin-bento-2col-grid" in treasury_js
    assert "fin-jslps-kpi-grid" in treasury_js
    donut_fn_body = treasury_js.split("function buildInteractiveDonutCard(")[1].split("function buildPatrimonyEvolutionChart(")[0]
    assert "`0 ${circ.toFixed(2)}`" not in donut_fn_body
    assert "cat-visual-dot" in donut_fn_body

    assert "media-fullwidth-catalog" in atlas_js
    assert "codex-unified-header" in codex_js
    assert "hub-orbital-stage" in app_js and "hub-classic-grid" in app_js and "classic-nav-orb" in app_js
    assert "sidebar.append(...[appHeader, viewsNav, contextSection, footer].filter(Boolean))" in app_js
    assert "getActiveRadarPalette" in radar_js
    donut_seg_css = styles_css.split(".fin-svg-donut-seg {")[1].split("}")[0]
    assert "transform-box: fill-box" not in donut_seg_css


def test_round17_sao_circular_echarts_symmetry() -> None:
    """Round 17: SAO Aincrad circular theme, ECharts offline bridge, 0 missing icons, circular Hub, Option B Classic Hub, strict Finance symmetry & modes."""
    from core.schemas import THEMES_ENUM, VALID_THEMES

    root = PROJECT_ROOT
    assert "theme-sao-aincrad" in THEMES_ENUM
    assert "theme-sao-aincrad" in VALID_THEMES
    assert (root / "ui" / "vendor" / "echarts.min.js").exists()

    dom_js = (root / "ui" / "js" / "dom.js").read_text(encoding="utf-8")
    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    treasury_js = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    echarts_js = (root / "ui" / "js" / "modules" / "finances" / "echarts-bridge.js").read_text(encoding="utf-8")
    chart_themes_js = (root / "ui" / "js" / "modules" / "finances" / "chart-themes.js").read_text(encoding="utf-8")
    styles_css = (root / "ui" / "styles.css").read_text(encoding="utf-8")
    index_html = (root / "ui" / "index.html").read_text(encoding="utf-8")

    assert "vendor/echarts.min.js" in index_html
    assert "renderMode: 'richText'" in echarts_js
    assert "'theme-sao-aincrad'" in chart_themes_js
    assert "body.theme-sao-aincrad" in styles_css

    for icon_name in ("bar-chart-2", "alert-circle", "calculator", "help-circle", "percent", "rotate-ccw", "trending-up", "users"):
        assert f"'{icon_name}':" in dom_js or f"  {icon_name}:" in dom_js

    assert "hub-orbital-canvas" in app_js and "hub-sao-orb-btn" in app_js and "is-sao-circular" in app_js
    assert ("hub-classic-focus-strip" in app_js or "hub-classic-op-row" in app_js) and "hub-classic-agenda-card" in app_js
    assert "buildChartExpandBtn" in treasury_js and "getActiveFinanceLayoutMode" in treasury_js
    assert "fin-bento-sym-row" in treasury_js and "is-sym-2x2" in treasury_js
    assert "fin-bento-2col-grid" in treasury_js and "fin-section-wrap" in treasury_js


def test_round18_spatial_orbital_live_charts_strata_posters() -> None:
    """Round 18: Spatial star/planets Bento Hub, lighter Classic Hub, continuous moving charts & icons, Strata 21-theme sync, enlarged posters w/o Wikipedia, visible Tutorial."""
    from core.schemas import VALID_THEMES

    root = PROJECT_ROOT
    state_js = (root / "ui" / "js" / "state.js").read_text(encoding="utf-8")
    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    atlas_js = (root / "ui" / "js" / "modules" / "atlas.js").read_text(encoding="utf-8")
    echarts_js = (root / "ui" / "js" / "modules" / "finances" / "echarts-bridge.js").read_text(encoding="utf-8")
    styles_css = (root / "ui" / "styles.css").read_text(encoding="utf-8")
    strata_js = (root / "apps" / "strata" / "ui" / "aegis-adapter.js").read_text(encoding="utf-8")
    strata_css = (root / "apps" / "strata" / "ui" / "aegis-adapter.css").read_text(encoding="utf-8")

    # 1. Theme renamed away from SAO in UI catalog while preserving internal ID
    assert "name: 'Órbita Estelar'" in state_js and "Aincrad SAO" not in state_js

    # 2. Spatial orbital canvas static frame (0 rAF idle loop) + lighter Classic Hub
    assert "orbitingBodies" in app_js and "hub-sao-orb-wrap" in styles_css
    assert "hub-classic-focus-strip" in app_js

    # 3. Smooth animated ECharts entry (sin effectScatter/lines infinitos a 60 FPS ni animaciones CSS infinitas en reposo)
    assert "animationDuration" in echarts_js and "cubicOut" in echarts_js
    assert "fin-donut-3d-svg" in styles_css and "ico3d-bar-wave-1" in styles_css

    # 4. Strata syncs ALL 21 themes
    for tid in VALID_THEMES:
        assert f"'{tid}'" in strata_js
    assert 'body[data-aegis-theme="theme-sao-aincrad"]' in strata_css
    assert 'body[data-aegis-theme="theme-forest-dark"]' in strata_css

    # 5. Entertainment enlarged posters & no Wikipedia button
    assert "Auto-completar Wikipedia" not in atlas_js
    assert "width: 94px;" in styles_css and "height: 136px;" in styles_css

    # 6. Topbar Tutorial permanently visible + Forest footer clean + non-crushed Terminal donut pills
    assert "topbar-tutorial-btn" in app_js and "topbar-tutorial-btn" in styles_css
    assert "body.theme-forest-dark #left-sidebar .nv-settings-btn" in styles_css
    assert "font-family: var(--font-sans)" in styles_css





















