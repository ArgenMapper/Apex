@echo off
setlocal
cd /d "%~dp0"
echo Iniciando Apex en MODO PRUEBA LIMPIA (perfil temporal aislado; tus datos reales en %%APPDATA%%\Apex no se tocan)...

if exist ".venv\Scripts\python.exe" (
    ".venv\Scripts\python.exe" main.py --fresh-test %*
    goto :done
)

if exist "dist\AEGIS_Terminal\AEGIS_Terminal.exe" (
    "dist\AEGIS_Terminal\AEGIS_Terminal.exe" --fresh-test %*
    goto :done
)

python main.py --fresh-test %*

:done
endlocal
