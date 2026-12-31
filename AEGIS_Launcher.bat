@echo off
setlocal EnableExtensions
chcp 65001 >nul
pushd "%~dp0"

set "PY_CONSOLE="
set "PY_GUI="

if exist "%~dp0.venv\Scripts\python.exe" (
    set "PY_CONSOLE=%~dp0.venv\Scripts\python.exe"
    if exist "%~dp0.venv\Scripts\pythonw.exe" (
        set "PY_GUI=%~dp0.venv\Scripts\pythonw.exe"
    ) else (
        set "PY_GUI=%~dp0.venv\Scripts\python.exe"
    )
    goto :check_deps
)

if exist "%~dp0venv\Scripts\python.exe" (
    set "PY_CONSOLE=%~dp0venv\Scripts\python.exe"
    if exist "%~dp0venv\Scripts\pythonw.exe" (
        set "PY_GUI=%~dp0venv\Scripts\pythonw.exe"
    ) else (
        set "PY_GUI=%~dp0venv\Scripts\python.exe"
    )
    goto :check_deps
)

for /f "delims=" %%D in ('dir /b /ad /o-n "%LOCALAPPDATA%\Python\pythoncore-*" 2^>nul') do (
    if exist "%LOCALAPPDATA%\Python\%%D\python.exe" (
        set "PY_CONSOLE=%LOCALAPPDATA%\Python\%%D\python.exe"
        if exist "%LOCALAPPDATA%\Python\%%D\pythonw.exe" (
            set "PY_GUI=%LOCALAPPDATA%\Python\%%D\pythonw.exe"
        ) else (
            set "PY_GUI=%LOCALAPPDATA%\Python\%%D\python.exe"
        )
        goto :check_deps
    )
)

if exist "%LOCALAPPDATA%\Python\bin\python.exe" (
    set "PY_CONSOLE=%LOCALAPPDATA%\Python\bin\python.exe"
    if exist "%LOCALAPPDATA%\Python\bin\pythonw.exe" (
        set "PY_GUI=%LOCALAPPDATA%\Python\bin\pythonw.exe"
    ) else (
        set "PY_GUI=%LOCALAPPDATA%\Python\bin\python.exe"
    )
    goto :check_deps
)

where py >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    set "PY_CONSOLE=py"
    where pyw >nul 2>&1
    if %ERRORLEVEL% EQU 0 (
        set "PY_GUI=pyw"
    ) else (
        set "PY_GUI=py"
    )
    goto :check_deps
)

where python >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    set "PY_CONSOLE=python"
    where pythonw >nul 2>&1
    if %ERRORLEVEL% EQU 0 (
        set "PY_GUI=pythonw"
    ) else (
        set "PY_GUI=python"
    )
    goto :check_deps
)

echo [AEGIS // TERMINAL] ERROR: No se encontro Python 3.11+ instalado en el sistema.
pause
popd
exit /b 1

:check_deps
"%PY_CONSOLE%" -c "import PySide6, jsonschema" >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [AEGIS // TERMINAL] Instalando dependencias requeridas desde requirements.txt...
    "%PY_CONSOLE%" -m pip install -r "%~dp0requirements.txt"
    if %ERRORLEVEL% NEQ 0 (
        echo [AEGIS // TERMINAL] ERROR: Fallo la instalacion de dependencias.
        pause
        popd
        exit /b 1
    )
)

start "" "%PY_GUI%" "%~dp0main.py" %*
popd
exit /b 0
