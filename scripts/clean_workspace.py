"""Limpieza segura de temporales y respaldos redundantes protegiendo %APPDATA%\\Apex, .apexvault y la última copia del usuario."""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import shutil

_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_BACKUPS_ROOT = Path.home() / "Documents" / "AEGIS_Backups"
DEFAULT_MIRROR_ROOT = Path.home() / "Documents" / "Apex_Respaldos"


def _dir_size_bytes(path: Path) -> int:
    if path.is_file():
        return path.stat().st_size
    total = 0
    for fp in path.rglob("*"):
        try:
            if fp.is_file():
                total += fp.stat().st_size
        except OSError:
            pass
    return total


def _latest_mtime(path: Path) -> float:
    newest = path.stat().st_mtime
    if path.is_dir():
        for fp in path.rglob("*"):
            try:
                mt = fp.stat().st_mtime
                if mt > newest:
                    newest = mt
            except OSError:
                pass
    return newest


def _is_protected_path(candidate: Path, protected_roots: list[Path]) -> bool:
    cand_res = candidate.resolve()
    if cand_res.suffix.lower() == ".apexvault":
        return True
    if cand_res.is_dir():
        for vp in cand_res.rglob("*.apexvault"):
            if vp.is_file():
                return True
    for root in protected_roots:
        try:
            root_res = root.resolve()
        except OSError:
            root_res = root
        if cand_res == root_res or root_res in cand_res.parents:
            return True
    return False


def build_protected_roots(backups_root: Path) -> tuple[list[Path], Path | None]:
    appdata = Path(os.environ.get("APPDATA", str(Path.home() / "AppData" / "Roaming")))
    protected: list[Path] = [
        appdata / "Apex",
        appdata / "AEGIS",
        DEFAULT_MIRROR_ROOT,
        backups_root / "snapshots",
    ]
    newest_user_backup: Path | None = None
    if backups_root.is_dir():
        candidates = [
            p
            for p in backups_root.iterdir()
            if p.name.lower() != "snapshots" and p.suffix.lower() != ".apexvault"
        ]
        if candidates:
            candidates.sort(key=_latest_mtime, reverse=True)
            newest_user_backup = candidates[0]
            protected.append(newest_user_backup)
    return protected, newest_user_backup


def scan_workspace_temps(repo_root: Path = _ROOT) -> list[Path]:
    targets: list[Path] = []
    build_dir = repo_root / "build"
    if build_dir.exists():
        targets.append(build_dir)
    pytest_cache = repo_root / ".pytest_cache"
    if pytest_cache.exists():
        targets.append(pytest_cache)
    for pycache in sorted(repo_root.rglob("__pycache__")):
        if ".venv" in pycache.parts or "venv" in pycache.parts or ".git" in pycache.parts:
            continue
        targets.append(pycache)
    return targets


def scan_old_backups(backups_root: Path, protected_roots: list[Path]) -> list[Path]:
    if not backups_root.is_dir():
        return []
    deletable: list[Path] = []
    for entry in sorted(backups_root.iterdir(), key=_latest_mtime, reverse=True):
        if _is_protected_path(entry, protected_roots):
            continue
        deletable.append(entry)
    return deletable


def main() -> None:
    parser = argparse.ArgumentParser(description="Limpieza segura del workspace y backups antiguos de Apex.")
    parser.add_argument("--dry-run", action="store_true", help="Solo reporta espacio recuperable sin borrar nada.")
    parser.add_argument("--clean-temps", action="store_true", help="Elimina build/, __pycache__/ y .pytest_cache/ del repo.")
    parser.add_argument("--clean-old-backups", action="store_true", help="Elimina backups antiguos redundantes preservando la última copia del usuario, snapshots/ y .apexvault.")
    parser.add_argument("--backups-root", type=Path, default=DEFAULT_BACKUPS_ROOT)
    args = parser.parse_args()

    effective_dry_run = args.dry_run or (not args.clean_temps and not args.clean_old_backups)
    backups_root = args.backups_root.resolve()
    protected_roots, newest_backup = build_protected_roots(backups_root)

    temps = scan_workspace_temps(_ROOT)
    old_backups = scan_old_backups(backups_root, protected_roots)
    temps_bytes = sum(_dir_size_bytes(p) for p in temps)
    backups_bytes = sum(_dir_size_bytes(p) for p in old_backups)

    print("Rutas estrictamente protegidas:")
    for pr in protected_roots:
        tag = " [ÚLTIMA COPIA DEL USUARIO]" if (newest_backup and pr.resolve() == newest_backup.resolve()) else ""
        print(f"  - {pr}{tag}")

    print(f"\nTemporales en repo ({len(temps)} rutas): {temps_bytes / (1024 * 1024):.2f} MB")
    print(f"Backups antiguos redundantes ({len(old_backups)} rutas): {backups_bytes / (1024 * 1024):.2f} MB")

    if effective_dry_run:
        print("\n[DRY-RUN] No se eliminó ningún archivo.")
        return

    freed_bytes = 0
    if args.clean_temps:
        for p in temps:
            sz = _dir_size_bytes(p)
            try:
                if p.is_dir():
                    shutil.rmtree(p, ignore_errors=False)
                else:
                    p.unlink(missing_ok=True)
                freed_bytes += sz
            except OSError as exc:
                print(f"  [omitido] {p}: {exc}")

    if args.clean_old_backups:
        for p in old_backups:
            if _is_protected_path(p, protected_roots):
                continue
            sz = _dir_size_bytes(p)
            try:
                if p.is_dir():
                    shutil.rmtree(p, ignore_errors=False)
                else:
                    p.unlink(missing_ok=True)
                freed_bytes += sz
            except OSError as exc:
                print(f"  [omitido] {p}: {exc}")

    print(f"\nEspacio liberado: {freed_bytes / (1024 * 1024):.2f} MB")


if __name__ == "__main__":
    main()
