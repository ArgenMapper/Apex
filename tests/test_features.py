"""Tests de arquitectura Pro desactivada: Feature flags, Entitlements inmutables, LicenseProvider y EventBus."""

from __future__ import annotations

from dataclasses import FrozenInstanceError
import pytest

from core.features import (
    Entitlements,
    EventBus,
    Feature,
    configure_features,
    get_current_entitlements,
    get_feature_snapshot,
    is_enabled,
    reset_features,
)
from core.licensing import FreeLicenseProvider, LicenseProvider


def test_all_pro_features_disabled_by_default_in_v1(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("AEGIS_DEBUG", raising=False)
    reset_features()
    provider = FreeLicenseProvider()
    configure_features(provider)

    expected_flags = {
        Feature.CLOUD_SYNC,
        Feature.ENCRYPTED_VAULT,
        Feature.UNLIMITED_CODEX,
        Feature.ADVANCED_ANALYTICS,
        Feature.CUSTOM_THEMES_EDITOR,
        Feature.PLUGINS,
        Feature.AI_ASSISTANT,
        Feature.EXPORT_PDF_WIKI,
        Feature.MULTI_PROFILE,
    }
    assert set(Feature) == expected_flags

    for feat in Feature:
        assert is_enabled(feat) is False
        assert is_enabled(feat.value) is False

    assert is_enabled("non_existent_flag") is False
    assert provider.validate("any-token") is False

    snap = get_feature_snapshot()
    assert all(v is False for v in snap.values())


def test_entitlements_object_is_strictly_immutable() -> None:
    ent = Entitlements(enabled_features=frozenset())
    with pytest.raises(FrozenInstanceError):
        ent.tier = "tampered"  # type: ignore[misc]

    with pytest.raises(AttributeError):
        ent.enabled_features.add(Feature.CLOUD_SYNC)  # type: ignore[attr-defined]


def test_dev_flags_override_ignored_without_aegis_debug_and_honored_with_debug(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    provider = FreeLicenseProvider()

    # En producción (sin AEGIS_DEBUG=1), dev_flags_override se ignora por completo
    monkeypatch.delenv("AEGIS_DEBUG", raising=False)
    configure_features(provider, dev_flags_override={"cloud_sync": True, "plugins": True})
    assert is_enabled(Feature.CLOUD_SYNC) is False
    assert is_enabled(Feature.PLUGINS) is False

    # Solo en desarrollo explícito con AEGIS_DEBUG=1 se permite probar el gating
    monkeypatch.setenv("AEGIS_DEBUG", "1")
    configure_features(provider, dev_flags_override={"cloud_sync": True})
    assert is_enabled(Feature.CLOUD_SYNC) is True
    assert is_enabled(Feature.ENCRYPTED_VAULT) is False

    monkeypatch.delenv("AEGIS_DEBUG", raising=False)
    reset_features()
    assert is_enabled(Feature.CLOUD_SYNC) is False


def test_custom_license_provider_injection() -> None:
    class MockProProvider(LicenseProvider):
        def get_entitlements(self) -> Entitlements:
            return Entitlements(enabled_features=frozenset({Feature.EXPORT_PDF_WIKI}), tier="pro_test")

        def validate(self, token: str) -> bool:
            return token == "VALID_LOCAL_TEST"

    provider = MockProProvider()
    assert provider.validate("VALID_LOCAL_TEST") is True
    configure_features(provider)
    assert get_current_entitlements().tier == "pro_test"
    assert is_enabled(Feature.EXPORT_PDF_WIKI) is True
    assert is_enabled(Feature.AI_ASSISTANT) is False
    reset_features()


def test_internal_event_bus_pub_sub_and_wildcard() -> None:
    bus = EventBus()
    received: list[tuple[str, dict]] = []
    wild: list[str] = []

    unsub = bus.subscribe("mission.completed", lambda ev, data: received.append((ev, data)))
    bus.subscribe("*", lambda ev, _data: wild.append(ev))

    bus.emit("mission.completed", {"id": "m-1"})
    assert received == [("mission.completed", {"id": "m-1"})]
    assert wild == ["mission.completed"]

    unsub()
    bus.emit("mission.completed", {"id": "m-2"})
    assert len(received) == 1
    assert len(wild) == 2


def test_application_launchers_and_icon_artifacts_present_and_valid() -> None:
    from core.paths import PROJECT_ROOT, UI_DIR

    exe_launcher = PROJECT_ROOT / "AEGIS_Terminal.exe"
    bat_launcher = PROJECT_ROOT / "AEGIS_Launcher.bat"
    pyw_launcher = PROJECT_ROOT / "AEGIS_Terminal.pyw"
    ico_file = UI_DIR / "aegis_terminal.ico"

    assert exe_launcher.is_file(), "Falta el launcher nativo AEGIS_Terminal.exe"
    assert exe_launcher.read_bytes()[:2] == b"MZ", "AEGIS_Terminal.exe no tiene cabecera PE válida"

    assert ico_file.is_file(), "Falta el icono ui/aegis_terminal.ico"
    assert ico_file.read_bytes()[:4] == b"\x00\x00\x01\x00", "El archivo .ico no tiene firma ICO válida"

    assert bat_launcher.is_file(), "Falta el launcher portable AEGIS_Launcher.bat"
    assert "main.py" in bat_launcher.read_text(encoding="utf-8")

    assert pyw_launcher.is_file(), "Falta la entrada sin consola AEGIS_Terminal.pyw"
    assert "from main import main" in pyw_launcher.read_text(encoding="utf-8")

    # Verificar que el código del launcher no inyecte CreateNoWindow=true sobre pythonw.exe (SW_HIDE)
    builder_src = (PROJECT_ROOT / "launcher_build.py").read_text(encoding="utf-8")
    assert "CreateNoWindow = !isGuiSubsystem" in builder_src


def test_single_instance_cross_desktop_ipc_yield_decision() -> None:
    from main import get_win32_desktop_name, handle_ipc_activation_payload, notify_existing_instance

    desk = get_win32_desktop_name()
    assert isinstance(desk, str) and len(desk) > 0

    # Mismo escritorio -> FOCUS
    assert handle_ipc_activation_payload(b"ACTIVATE:Default\n", "Default") == "FOCUS"
    assert handle_ipc_activation_payload(b"ACTIVATE:default\n", "Default") == "FOCUS"
    assert handle_ipc_activation_payload(b"ACTIVATE", "Default") == "FOCUS"

    # Escritorio aislado (ej. exebox sandbox) vs escritorio interactivo Default -> YIELD
    assert handle_ipc_activation_payload(b"ACTIVATE:Default\n", "exebox-sandbox") == "YIELD"
    assert notify_existing_instance("Default", server_name="aegis_nonexistent_pipe_test") == "UNREACHABLE"


def test_ipc_open_strata_file_payload_and_startup_resolution(tmp_path) -> None:
    from main import _resolve_startup_file, handle_ipc_activation_payload, parse_ipc_open_file

    sample = tmp_path / "Obra Maestra.strata"
    sample.write_text("{}", encoding="utf-8")
    unsupported = tmp_path / "script.exe"
    unsupported.write_text("x", encoding="utf-8")

    payload = b"ACTIVATE:Default|FILE:C:\\Users\\Test\\Obra.strata\n"
    assert handle_ipc_activation_payload(payload, "Default") == "FOCUS"
    assert handle_ipc_activation_payload(payload, "exebox-sandbox") == "YIELD"
    assert parse_ipc_open_file(payload) == r"C:\Users\Test\Obra.strata"
    assert parse_ipc_open_file(b"ACTIVATE:Default\n") is None

    assert _resolve_startup_file(f'"{sample}"') == str(sample.resolve())
    assert _resolve_startup_file(str(unsupported)) is None
    assert _resolve_startup_file(str(tmp_path / "missing.strata")) is None
