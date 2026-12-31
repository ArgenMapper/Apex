"""Integración nativa con Windows: inicio automático (HKCU Run), atajos globales Win32 y preferencias de bandeja/flyout."""

from __future__ import annotations

import ctypes
import sys
from pathlib import Path
from typing import Any, Callable

from PySide6.QtCore import QAbstractNativeEventFilter, QTimer

AUTOSTART_RUN_SUBKEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
AUTOSTART_VALUE_NAME = "Apex"

WM_HOTKEY = 0x0312
MOD_ALT = 0x0001
MOD_CONTROL = 0x0002
MOD_SHIFT = 0x0004
MOD_WIN = 0x0008
MOD_NOREPEAT = 0x4000

HOTKEY_ID_QUICK_CAPTURE = 0xA101
HOTKEY_ID_FLYOUT = 0xA102

_VK_MAP: dict[str, int] = {
    "SPACE": 0x20,
    "TAB": 0x09,
    "ENTER": 0x0D,
    "RETURN": 0x0D,
    "ESC": 0x1B,
    "ESCAPE": 0x1B,
    "UP": 0x26,
    "DOWN": 0x28,
    "LEFT": 0x25,
    "RIGHT": 0x27,
}
for _ch in "ABCDEFGHIJKLMNOPQRSTUVWXYZ":
    _VK_MAP[_ch] = ord(_ch)
for _d in "0123456789":
    _VK_MAP[_d] = ord(_d)
for _fn in range(1, 13):
    _VK_MAP[f"F{_fn}"] = 0x6F + _fn

QUICK_CAPTURE_HOTKEY_PRESETS: tuple[str, ...] = (
    "Ctrl+Alt+Space",
    "Ctrl+Shift+Space",
    "Ctrl+Alt+Q",
    "Ctrl+Alt+N",
    "Alt+Shift+Space",
)

FLYOUT_HOTKEY_PRESETS: tuple[str, ...] = (
    "Ctrl+Alt+A",
    "Ctrl+Alt+F",
    "Ctrl+Shift+A",
    "",
)

DEFAULT_DESKTOP_PREFS: dict[str, Any] = {
    "launch_on_startup": False,
    "startup_mode": "visible",          # "visible" | "minimized"
    "minimize_to_tray_on_close": True,
    "finance_widget_enabled": False,    # Retrocompatible; en modo Flyout el panel se abre a demanda desde la bandeja
    "finance_widget_pinned": False,     # Retrocompatible
    "finance_widget_pos": None,         # Retrocompatible
    "widget_mode": "flyout",            # "flyout" (panel anclado a la barra de tareas, cero invasión en escritorio)
    "native_notifications_enabled": True,
    "quick_capture_enabled": True,
    "quick_capture_hotkey": "Ctrl+Alt+Space",
    "flyout_hotkey": "Ctrl+Alt+A",
}


def parse_hotkey_spec(spec: Any) -> tuple[int, int] | None:
    """Convierte un atajo textual (ej. 'Ctrl+Alt+Space') en (modifiers, virtual_key) para Win32 RegisterHotKey."""
    raw = str(spec or "").strip()
    if not raw:
        return None
    parts = [p.strip().upper() for p in raw.split("+") if p.strip()]
    if len(parts) < 2:
        return None

    mods = 0
    vk: int | None = None
    for tok in parts:
        if tok in {"CTRL", "CONTROL"}:
            mods |= MOD_CONTROL
        elif tok == "ALT":
            mods |= MOD_ALT
        elif tok == "SHIFT":
            mods |= MOD_SHIFT
        elif tok in {"WIN", "META", "SUPER"}:
            mods |= MOD_WIN
        elif tok in _VK_MAP and vk is None:
            vk = _VK_MAP[tok]
        else:
            return None

    if mods == 0 or vk is None:
        return None
    return (mods | MOD_NOREPEAT, vk)


def canonicalize_hotkey_spec(spec: Any, *, allow_empty: bool = False, fallback: str = "Ctrl+Alt+Space") -> str:
    """Valida y normaliza un string de atajo global (ej. 'ctrl+alt+space' -> 'Ctrl+Alt+Space')."""
    raw = str(spec or "").strip()
    if not raw:
        return "" if allow_empty else fallback
    if parse_hotkey_spec(raw) is None:
        return "" if allow_empty else fallback
    parts = [p.strip().upper() for p in raw.split("+") if p.strip()]
    mods_out: list[str] = []
    key_out = ""
    for tok in parts:
        if tok in {"CTRL", "CONTROL"} and "Ctrl" not in mods_out:
            mods_out.append("Ctrl")
        elif tok == "ALT" and "Alt" not in mods_out:
            mods_out.append("Alt")
        elif tok == "SHIFT" and "Shift" not in mods_out:
            mods_out.append("Shift")
        elif tok in {"WIN", "META", "SUPER"} and "Win" not in mods_out:
            mods_out.append("Win")
        elif tok in _VK_MAP:
            key_out = "Space" if tok == "SPACE" else tok
    if not mods_out or not key_out:
        return "" if allow_empty else fallback
    return "+".join([*mods_out, key_out])


def normalize_desktop_prefs(raw: Any, base: Any = None) -> dict[str, Any]:
    """Normaliza y valida el bloque retrocompatible desktop_prefs de config.json."""
    out: dict[str, Any] = dict(DEFAULT_DESKTOP_PREFS)
    for src in (base, raw):
        if not isinstance(src, dict):
            continue
        if "launch_on_startup" in src:
            out["launch_on_startup"] = bool(src["launch_on_startup"])
        if src.get("startup_mode") in {"visible", "minimized"}:
            out["startup_mode"] = str(src["startup_mode"])
        if "minimize_to_tray_on_close" in src:
            out["minimize_to_tray_on_close"] = bool(src["minimize_to_tray_on_close"])
        if "finance_widget_enabled" in src:
            out["finance_widget_enabled"] = bool(src["finance_widget_enabled"])
        if "finance_widget_pinned" in src:
            out["finance_widget_pinned"] = bool(src["finance_widget_pinned"])
        if "widget_mode" in src and src.get("widget_mode") in {"flyout"}:
            out["widget_mode"] = "flyout"
        if "native_notifications_enabled" in src:
            out["native_notifications_enabled"] = bool(src["native_notifications_enabled"])
        if "quick_capture_enabled" in src:
            out["quick_capture_enabled"] = bool(src["quick_capture_enabled"])
        if "quick_capture_hotkey" in src:
            out["quick_capture_hotkey"] = canonicalize_hotkey_spec(
                src["quick_capture_hotkey"],
                allow_empty=False,
                fallback=DEFAULT_DESKTOP_PREFS["quick_capture_hotkey"],
            )
        if "flyout_hotkey" in src:
            out["flyout_hotkey"] = canonicalize_hotkey_spec(
                src["flyout_hotkey"],
                allow_empty=True,
                fallback=DEFAULT_DESKTOP_PREFS["flyout_hotkey"],
            )
        if "finance_widget_pos" in src:
            pos = src["finance_widget_pos"]
            if pos is None:
                out["finance_widget_pos"] = None
            elif isinstance(pos, dict) and "x" in pos and "y" in pos:
                try:
                    x = max(-4000, min(10000, int(pos["x"])))
                    y = max(-4000, min(10000, int(pos["y"])))
                    out["finance_widget_pos"] = {"x": x, "y": y}
                except (TypeError, ValueError):
                    pass
    return out


def apply_win11_rounded_corners(hwnd: int) -> bool:
    """Aplica esquinas redondeadas nativas en Windows 11 (DWMWA_WINDOW_CORNER_PREFERENCE = 2) con fallback seguro."""
    if sys.platform != "win32" or not hwnd:
        return False
    try:
        dwmapi = ctypes.windll.dwmapi
        DWMWA_WINDOW_CORNER_PREFERENCE = 33
        DWMWCP_ROUND = ctypes.c_int(2)
        res = dwmapi.DwmSetWindowAttribute(
            ctypes.c_void_p(int(hwnd)),
            ctypes.c_uint(DWMWA_WINDOW_CORNER_PREFERENCE),
            ctypes.byref(DWMWCP_ROUND),
            ctypes.sizeof(DWMWCP_ROUND),
        )
        return int(res) == 0
    except Exception:
        return False


class WinGlobalHotkeyManager(QAbstractNativeEventFilter):
    """Gestiona atajos globales Win32 (`RegisterHotKey`) sin levantar el WebView y con limpieza total al cerrar."""

    def __init__(self) -> None:
        super().__init__()
        self._registered_ids: set[int] = set()
        self._callbacks: dict[int, Callable[[], None]] = {}
        self._specs: dict[int, str] = {}

    def register_hotkey(self, hotkey_id: int, spec: str, callback: Callable[[], None]) -> bool:
        self.unregister_hotkey(hotkey_id)
        if sys.platform != "win32":
            return False
        parsed = parse_hotkey_spec(spec)
        if parsed is None:
            return False
        mods, vk = parsed
        try:
            ok = bool(ctypes.windll.user32.RegisterHotKey(None, int(hotkey_id), int(mods), int(vk)))
        except Exception:
            ok = False
        if ok:
            self._registered_ids.add(int(hotkey_id))
            self._callbacks[int(hotkey_id)] = callback
            self._specs[int(hotkey_id)] = str(spec)
        return ok

    def unregister_hotkey(self, hotkey_id: int) -> None:
        hk = int(hotkey_id)
        if sys.platform == "win32" and hk in self._registered_ids:
            try:
                ctypes.windll.user32.UnregisterHotKey(None, hk)
            except Exception:
                pass
        self._registered_ids.discard(hk)
        self._callbacks.pop(hk, None)
        self._specs.pop(hk, None)

    def unregister_all(self) -> None:
        for hk in list(self._registered_ids):
            self.unregister_hotkey(hk)

    def status(self) -> dict[str, Any]:
        return {
            "supported": sys.platform == "win32",
            "quick_capture_active": HOTKEY_ID_QUICK_CAPTURE in self._registered_ids,
            "quick_capture_hotkey": self._specs.get(HOTKEY_ID_QUICK_CAPTURE, ""),
            "flyout_active": HOTKEY_ID_FLYOUT in self._registered_ids,
            "flyout_hotkey": self._specs.get(HOTKEY_ID_FLYOUT, ""),
        }

    def nativeEventFilter(self, eventType: Any, message: Any) -> tuple[bool, int]:
        if sys.platform != "win32" or not self._registered_ids:
            return False, 0
        try:
            et = bytes(eventType)
        except Exception:
            return False, 0
        if et not in (b"windows_generic_MSG", b"windows_dispatcher_MSG"):
            return False, 0
        try:
            import ctypes.wintypes as wintypes

            msg = wintypes.MSG.from_address(int(message))
            if msg.message == WM_HOTKEY:
                hk = int(msg.wParam)
                cb = self._callbacks.get(hk)
                if cb is not None:
                    QTimer.singleShot(0, cb)
                    return True, 0
        except Exception:
            pass
        return False, 0


def resolve_autostart_command(*, start_minimized: bool = False) -> str:
    """Construye el comando seguro para HKCU\\...\\Run sin requerir privilegios de administrador."""
    flag = " --minimized" if start_minimized else ""
    if getattr(sys, "frozen", False):
        exe_path = Path(sys.executable).resolve()
        return f'"{exe_path}"{flag}'

    repo_root = Path(__file__).resolve().parent.parent
    launcher_exe = repo_root / "AEGIS_Terminal.exe"
    if launcher_exe.is_file():
        return f'"{launcher_exe.resolve()}"{flag}'

    py_exe = Path(sys.executable).resolve()
    pyw_exe = py_exe.with_name("pythonw.exe")
    runner = pyw_exe if pyw_exe.is_file() else py_exe
    main_py = (repo_root / "main.py").resolve()
    return f'"{runner}" "{main_py}"{flag}'


def get_windows_autostart_state() -> dict[str, Any]:
    """Consulta el estado real del registro HKCU\\...\\Run para Apex."""
    if sys.platform != "win32":
        return {"supported": False, "enabled": False, "start_minimized": False, "command": ""}
    try:
        import winreg

        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, AUTOSTART_RUN_SUBKEY, 0, winreg.KEY_READ) as key:
            val, _ = winreg.QueryValueEx(key, AUTOSTART_VALUE_NAME)
            cmd = str(val or "").strip()
            return {
                "supported": True,
                "enabled": bool(cmd),
                "start_minimized": "--minimized" in cmd.lower(),
                "command": cmd,
            }
    except FileNotFoundError:
        return {"supported": True, "enabled": False, "start_minimized": False, "command": ""}
    except OSError:
        return {"supported": True, "enabled": False, "start_minimized": False, "command": ""}


def set_windows_autostart(enabled: bool, *, start_minimized: bool = False) -> dict[str, Any]:
    """Activa o desactiva el arranque automático de Apex en Windows (usuario actual)."""
    if sys.platform != "win32":
        return {"supported": False, "enabled": False, "start_minimized": False, "command": ""}
    import winreg

    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, AUTOSTART_RUN_SUBKEY) as key:
        if enabled:
            cmd = resolve_autostart_command(start_minimized=start_minimized)
            winreg.SetValueEx(key, AUTOSTART_VALUE_NAME, 0, winreg.REG_SZ, cmd)
            return {"supported": True, "enabled": True, "start_minimized": bool(start_minimized), "command": cmd}
        try:
            winreg.DeleteValue(key, AUTOSTART_VALUE_NAME)
        except FileNotFoundError:
            pass
        return {"supported": True, "enabled": False, "start_minimized": False, "command": ""}
