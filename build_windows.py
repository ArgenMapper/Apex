"""Empaquetado unificado de Windows para AEGIS // TERMINAL + Strata.

Construye dist/AEGIS_Terminal (--onedir con PyInstaller) y genera dist/AEGIS_Setup.exe
usando Inno Setup 6 (installer/aegis_setup.iss) si ISCC.exe está instalado, o el
compilador nativo csc.exe (installer/build_installer.py) como respaldo reproducible.
Además sincroniza opcionalmente %LOCALAPPDATA%\\Programs\\AEGIS_Terminal sin tocar
la carpeta data/ ni %APPDATA%\\AEGIS.
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from core.strata_icon import ensure_strata_doc_icon
from installer.build_installer import (
    APP_EXE_NAME,
    build_pyinstaller_bundle,
    compile_windows_setup_exe,
    create_payload_zip,
    generate_icon,
)

INNO_SCRIPT_PATH = ROOT_DIR / "installer" / "aegis_setup.iss"


def find_iscc_exe() -> Path | None:
    """Busca ISCC.exe de Inno Setup en PATH y ubicaciones estándar de Windows."""
    from_path = shutil.which("ISCC") or shutil.which("ISCC.exe")
    if from_path:
        p = Path(from_path)
        if p.is_file():
            return p

    candidates = []
    for env_var in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"):
        base = os.environ.get(env_var)
        if not base:
            continue
        base_path = Path(base)
        candidates.extend(
            [
                base_path / "Inno Setup 6" / "ISCC.exe",
                base_path / "Inno Setup 5" / "ISCC.exe",
                base_path / "Programs" / "Inno Setup 6" / "ISCC.exe",
            ]
        )
    for cand in candidates:
        if cand.is_file():
            return cand
    return None


def _sync_local_programs_install(bundle_dir: Path) -> Path | None:
    """Actualiza %LOCALAPPDATA%\\Programs\\Apex (y AEGIS_Terminal si existe) preservando data/ del usuario."""
    local_app = os.environ.get("LOCALAPPDATA")
    if not local_app:
        return None
    programs_root = Path(local_app) / "Programs"
    primary_dir = programs_root / "Apex"
    legacy_dir = programs_root / "AEGIS_Terminal"
    targets = [primary_dir]
    if legacy_dir.is_dir():
        targets.append(legacy_dir)

    # Si AEGIS_Terminal.exe estuviera ejecutándose, intentar cierre limpio primero
    subprocess.run(
        ["taskkill", "/IM", APP_EXE_NAME, "/T", "/F"],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=False,
    )

    for target_dir in targets:
        target_dir.mkdir(parents=True, exist_ok=True)
        # Eliminar módulos retirados en instalaciones previas (widget externo y Hub 3D)
        for stale_rel in (
            "_internal/ui/js/modules/hub-director.js",
            "_internal/core/finance_widget.py",
        ):
            stale_p = target_dir / stale_rel
            if stale_p.is_file():
                try:
                    stale_p.unlink()
                except OSError:
                    pass
        for src in bundle_dir.iterdir():
            if src.name.lower() == "data":
                continue
            dst = target_dir / src.name
            if src.is_dir():
                shutil.copytree(src, dst, dirs_exist_ok=True)
            else:
                shutil.copy2(src, dst)

    target_dir = primary_dir

    # Registrar icono .strata si estamos en Windows
    try:
        import winreg

        exe_path = str(target_dir / APP_EXE_NAME)
        strata_ico = target_dir / "strata_doc.ico"
        icon_val = f'"{strata_ico if strata_ico.exists() else (target_dir / "aegis_terminal.ico")}",0'
        open_cmd = f'"{exe_path}" "%1"'
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Classes\.strata") as k:
            winreg.SetValueEx(k, "", 0, winreg.REG_SZ, "Strata.Project")
            winreg.SetValueEx(k, "Content Type", 0, winreg.REG_SZ, "application/x-strata-project")
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Classes\.strata\OpenWithProgids") as k:
            winreg.SetValueEx(k, "Strata.Project", 0, winreg.REG_SZ, "")
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Classes\Strata.Project") as k:
            winreg.SetValueEx(k, "", 0, winreg.REG_SZ, "Proyecto de AEGIS Strata")
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Classes\Strata.Project\DefaultIcon") as k:
            winreg.SetValueEx(k, "", 0, winreg.REG_SZ, icon_val)
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Classes\Strata.Project\shell\open\command") as k:
            winreg.SetValueEx(k, "", 0, winreg.REG_SZ, open_cmd)
    except Exception:
        pass

    return target_dir


def build_windows_release(
    output_dir: Path | None = None,
    *,
    skip_bundle: bool = False,
    sync_local: bool = True,
) -> dict[str, str]:
    """Compila el bundle --onedir y genera dist/AEGIS_Setup.exe."""
    out_dir = (output_dir or (ROOT_DIR / "dist")).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    bundle_dir = out_dir / "AEGIS_Terminal"
    setup_exe = out_dir / "AEGIS_Setup.exe"

    with tempfile.TemporaryDirectory(prefix="aegis_win_build_") as tmp:
        work_dir = Path(tmp)
        ico_path = generate_icon(work_dir / "aegis_terminal.ico")
        if skip_bundle and (bundle_dir / APP_EXE_NAME).is_file():
            shutil.copy2(ico_path, bundle_dir / "aegis_terminal.ico")
            ensure_strata_doc_icon(bundle_dir / "strata_doc.ico", force=True)
        else:
            print("[1/3] Compilando AEGIS_Terminal en modo --onedir (PyInstaller)...")
            bundle_dir = build_pyinstaller_bundle(out_dir, work_dir, ico_path)

        cloud_cfg = bundle_dir / "_internal" / "core" / "conexion_nube.json"
        if not cloud_cfg.is_file():
            raise RuntimeError(f"Falta conexion_nube.json en el bundle compilado: {cloud_cfg}")

        iscc = find_iscc_exe()
        installer_engine = "inno_setup"
        if iscc is not None and INNO_SCRIPT_PATH.is_file():
            print(f"[2/3] Compilando instalador Inno Setup con {iscc}...")
            res = subprocess.run(
                [str(iscc), f"/O{out_dir}", str(INNO_SCRIPT_PATH)],
                cwd=str(ROOT_DIR),
                stdin=subprocess.DEVNULL,
                check=False,
            )
            if res.returncode != 0 or not setup_exe.is_file():
                raise RuntimeError(f"ISCC.exe falló con código {res.returncode}.")
        else:
            installer_engine = "native_csc_fallback"
            print("[2/3] ISCC.exe (Inno Setup) no instalado en este equipo; usando compilador nativo Windows (csc.exe)...")
            zip_path = create_payload_zip(bundle_dir, work_dir / "AEGIS_Payload.zip")
            setup_exe = compile_windows_setup_exe(zip_path, ico_path, setup_exe)

    synced_dir: Path | None = None
    if sync_local:
        print("[3/3] Actualizando instalación local en %LOCALAPPDATA%\\Programs\\AEGIS_Terminal (preservando data/)...")
        synced_dir = _sync_local_programs_install(bundle_dir)
    else:
        print("[3/3] Sincronización local omitida (--no-sync).")

    return {
        "bundle_dir": str(bundle_dir),
        "bundle_exe": str(bundle_dir / APP_EXE_NAME),
        "setup_exe": str(setup_exe),
        "inno_script": str(INNO_SCRIPT_PATH),
        "installer_engine": installer_engine,
        "synced_dir": str(synced_dir) if synced_dir else "",
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Compila AEGIS_Terminal (--onedir) y dist/AEGIS_Setup.exe para Windows.")
    parser.add_argument("--output-dir", type=Path, default=ROOT_DIR / "dist", help="Directorio destino (default: ./dist)")
    parser.add_argument("--skip-bundle", action="store_true", help="Reutiliza dist/AEGIS_Terminal existente si ya está compilado.")
    parser.add_argument("--no-sync", action="store_true", help="No actualiza %%LOCALAPPDATA%%\\Programs\\AEGIS_Terminal.")
    args = parser.parse_args()

    result = build_windows_release(
        args.output_dir,
        skip_bundle=args.skip_bundle,
        sync_local=not args.no_sync,
    )
    print(f"Bundle listo : {result['bundle_exe']}")
    print(f"Setup listo  : {result['setup_exe']} ({result['installer_engine']})")
    print(f"Script Inno  : {result['inno_script']}")
    if result["synced_dir"]:
        print(f"Instalación  : {result['synced_dir']}")


if __name__ == "__main__":
    main()
