"""Crea snapshots livianos solo de código fuente (< 5 MB) en Documents\\AEGIS_Backups\\snapshots."""

from __future__ import annotations

import argparse
from datetime import datetime
from pathlib import Path
import zipfile

_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SNAPSHOTS_DIR = Path.home() / "Documents" / "AEGIS_Backups" / "snapshots"

INCLUDE_DIRS = ("core", "ui", "apps", "installer", "scripts", "tests")
INCLUDE_ROOT_FILES = ("main.py", "requirements.txt", "README.md", "probar_usuario_nuevo.bat")
EXCLUDE_DIR_NAMES = {
    "__pycache__",
    ".pytest_cache",
    ".git",
    ".venv",
    "venv",
    "build",
    "dist",
    "node_modules",
    "cloud_profiles",
    "accounts",
}
EXCLUDE_EXTS = {".pyc", ".pyo", ".exe", ".dll", ".pyd", ".zip", ".7z", ".pdf", ".pak", ".bin", ".sqlite", ".db"}
CODE_TEXT_EXTS = {".py", ".js", ".mjs", ".css", ".html", ".json", ".svg", ".md", ".txt", ".bat", ".ini", ".toml", ".yml", ".yaml", ".ps1"}


def _should_include(path: Path, *, include_small_assets: bool = True) -> bool:
    if not path.is_file():
        return False
    for part in path.parts:
        if part in EXCLUDE_DIR_NAMES:
            return False
    ext = path.suffix.lower()
    if ext in EXCLUDE_EXTS:
        return False
    if ext in CODE_TEXT_EXTS:
        return True
    if include_small_assets and ext in {".png", ".ico", ".woff2"} and path.stat().st_size <= 250 * 1024:
        return True
    return False


def create_code_snapshot(
    output_dir: Path | str | None = None,
    *,
    max_keep: int = 10,
) -> tuple[Path, int, list[Path]]:
    target_dir = Path(output_dir) if output_dir else DEFAULT_SNAPSHOTS_DIR
    target_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    zip_path = target_dir / f"apex_code_{stamp}.zip"

    files_written = 0
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for rel_file in INCLUDE_ROOT_FILES:
            fp = _ROOT / rel_file
            if _should_include(fp):
                zf.write(fp, arcname=fp.relative_to(_ROOT).as_posix())
                files_written += 1
        for folder in INCLUDE_DIRS:
            root_sub = _ROOT / folder
            if not root_sub.is_dir():
                continue
            for fp in sorted(root_sub.rglob("*")):
                if any(part in EXCLUDE_DIR_NAMES for part in fp.relative_to(_ROOT).parts):
                    continue
                if _should_include(fp):
                    zf.write(fp, arcname=fp.relative_to(_ROOT).as_posix())
                    files_written += 1

    all_snaps = sorted(target_dir.glob("apex_code_*.zip"), key=lambda p: p.stat().st_mtime, reverse=True)
    pruned: list[Path] = []
    for old_zip in all_snaps[max_keep:]:
        try:
            old_zip.unlink()
            pruned.append(old_zip)
        except OSError:
            pass
    return zip_path, files_written, pruned


def main() -> None:
    parser = argparse.ArgumentParser(description="Crea un snapshot liviano (.zip) del código fuente de Apex.")
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_SNAPSHOTS_DIR)
    parser.add_argument("--max-keep", type=int, default=10)
    args = parser.parse_args()

    zip_path, count, pruned = create_code_snapshot(args.out_dir, max_keep=max(1, args.max_keep))
    mb = zip_path.stat().st_size / (1024 * 1024)
    print(f"Snapshot creado: {zip_path} ({mb:.2f} MB, {count} archivos, {len(pruned)} snapshots antiguos rotados)")


if __name__ == "__main__":
    main()
