"""Replace only application resources, with staging, lock checks and rollback.

Never terminate processes: an editor can contain unsaved manuscripts. User data
beside the program is never moved, enumerated for deletion or overwritten.
"""
import ctypes
import os
import re
import shutil
import sys
import tempfile
import hashlib
from contextlib import contextmanager
from pathlib import Path

PROGRAM_NAMES = {'_internal', 'ui', 'core', 'main.py', 'bootstrap.json', 'app_icon.ico',
                 'Strata.exe', 'Desinstalar_Strata.exe', 'README.md', 'DISTRIBUCION.md'}


class InstallBlockedError(PermissionError):
    pass


@contextmanager
def destination_lock(destination):
    if sys.platform != 'win32':
        yield
        return
    from ctypes import wintypes
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.CreateMutexW.argtypes = [ctypes.c_void_p, wintypes.BOOL, wintypes.LPCWSTR]
    kernel.CreateMutexW.restype = wintypes.HANDLE
    kernel.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    kernel.ReleaseMutex.argtypes = [wintypes.HANDLE]
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    name = 'Local\\StrataSetup-' + hashlib.sha256(str(Path(destination).resolve()).casefold().encode()).hexdigest()
    handle = kernel.CreateMutexW(None, False, name)
    if not handle:
        raise InstallBlockedError('Windows no permitió reservar la instalación. Cierra las otras ventanas del instalador.')
    acquired = False
    try:
        acquired = kernel.WaitForSingleObject(handle, 0) in (0, 128)
        if not acquired:
            raise InstallBlockedError('Otro instalador está actualizando esta carpeta. Espera a que termine antes de reintentar.')
        yield
    finally:
        if acquired:
            kernel.ReleaseMutex(handle)
        kernel.CloseHandle(handle)


def program_name(name):
    return name in PROGRAM_NAMES or bool(re.fullmatch(r'(ACTUALIZACION_\d+\.md|supabase_v\d+\.sql)', name))


def checked_tree(entry, root):
    root = root.resolve()
    pending = [entry]
    while pending:
        path = pending.pop()
        if path.is_symlink() or path.is_junction() or not path.resolve().is_relative_to(root):
            raise ValueError('No se admiten enlaces en los archivos de la aplicación: ' + str(path))
        yield path
        if path.is_dir():
            pending.extend(path.iterdir())


def ensure_replaceable(paths):
    """Probe Windows DELETE/write access without changing file contents."""
    if sys.platform != 'win32':
        return
    from ctypes import wintypes
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    create = kernel.CreateFileW
    create.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD,
                       ctypes.c_void_p, wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
    create.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    invalid = ctypes.c_void_p(-1).value
    for path in paths:
        # Directories need BACKUP_SEMANTICS; probe children independently too.
        directory = path.is_dir()
        access = 0x00010000 | (0 if directory else 0x40000000)  # DELETE | GENERIC_WRITE
        handle = create(str(path), access, 7, None, 3, 0x02000000 if directory else 0, None)
        if handle == invalid:
            code = ctypes.get_last_error()
            raise InstallBlockedError(
                f'Windows no permite reemplazar «{path.name}» (error {code}). '
                'Puede estar en uso o tener permisos restringidos. Guarda tu trabajo, '
                'cierra Strata y otras ventanas del instalador y pulsa Reintentar. '
                'Si continúa, reinicia Windows y vuelve a intentarlo. '
                'No se modificaron los archivos de la instalación.\n' + str(path))
        kernel.CloseHandle(handle)


def remove_entry(path, root):
    """Delete only a checked, directly owned entry inside our stage/program root."""
    root = root.resolve()
    if path.parent.resolve() != root or path.is_symlink() or path.is_junction() or not path.resolve().is_relative_to(root):
        raise ValueError('Ruta de mantenimiento fuera de su contenedor: ' + str(path))
    if path.is_dir():
        # Verify descendants as well, before any recursive deletion.
        list(checked_tree(path, root))
        shutil.rmtree(path)
    elif path.exists():
        path.unlink()


def install_runtime(source, destination, verify, prepare=None, progress=None):
    with destination_lock(destination):
        return _install_runtime(source, destination, verify, prepare, progress)


def _install_runtime(source, destination, verify, prepare=None, progress=None):
    source, destination = Path(source).resolve(), Path(destination).resolve()
    if source == destination or source.is_relative_to(destination) or destination.is_relative_to(source) or len(destination.parts) < 3:
        raise ValueError('Elige una carpeta de instalación independiente del paquete fuente.')
    entries = list(source.iterdir())
    if not (source/'Strata.exe').is_file() or not (source/'_internal').is_dir():
        raise ValueError('El paquete no contiene un runtime de Strata completo.')
    if any(not program_name(path.name) for path in entries):
        raise ValueError('El paquete contiene archivos ajenos a la aplicación. Vuelve a compilarlo.')
    for entry in entries:
        list(checked_tree(entry, source))
    existing = [p for p in destination.iterdir() if program_name(p.name)] if destination.exists() else []
    paths = [p for entry in existing for p in checked_tree(entry, destination)]
    ensure_replaceable(paths)  # Nothing in destination has changed yet.
    destination.parent.mkdir(parents=True, exist_ok=True)
    stage = Path(tempfile.mkdtemp(prefix='.strata-install-', dir=destination.parent)).resolve()
    if stage.parent != destination.parent or not stage.name.startswith('.strata-install-'):
        raise ValueError('Carpeta temporal inválida.')
    new, old = stage/'new', stage/'old'
    new.mkdir(); old.mkdir()
    backed_up, installed = [], []
    preserve = False
    try:
        for entry in entries:
            target = new/entry.name
            if entry.is_dir():
                shutil.copytree(entry, target)
            else:
                shutil.copy2(entry, target)
        if prepare:
            prepare(new)
        if any(not program_name(p.name) for p in new.iterdir()):
            raise ValueError('La preparación agregó archivos ajenos al programa.')
        if progress:
            progress('Verificando la nueva versión antes de cambiar la instalación…')
        verify(new)
        ensure_replaceable(paths)  # Detect a program opened during preparation.
        destination.mkdir(exist_ok=True)
        try:
            for entry in existing:
                os.replace(entry, old/entry.name)
                backed_up.append(entry.name)
            for entry in new.iterdir():
                os.replace(entry, destination/entry.name)
                installed.append(entry.name)
            verify(destination)
        except Exception as original:
            try:
                for name in reversed(installed):
                    remove_entry(destination/name, destination)
                for name in reversed(backed_up):
                    os.replace(old/name, destination/name)
            except Exception as rollback:
                preserve = True
                raise RuntimeError('Windows impidió restaurar algunos archivos. No se borró la copia de la versión anterior: '
                                   + str(old) + '. Reinicia Windows antes de recuperar esa copia.') from rollback
            if isinstance(original, PermissionError):
                raise InstallBlockedError('Windows bloqueó la actualización. Se restauró la versión anterior. '
                    'Guarda tu trabajo, cierra Strata y vuelve a intentarlo; si continúa, reinicia Windows.\n'
                    + str(original)) from original
            raise
    finally:
        if not preserve:
            try:
                remove_entry(stage, stage.parent)
            except OSError:
                # A scanner can briefly hold stage files. Never turn a successful
                # update into a failure or touch unrelated data to clean them.
                if progress:
                    progress('Windows mantiene archivos temporales en uso: ' + str(stage))
    return destination
