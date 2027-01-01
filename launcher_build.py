"""Compilador del Launcher nativo de escritorio (AEGIS_Terminal.exe) e icono táctico."""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from PySide6.QtGui import QGuiApplication

from core.icon_gen import build_ico_bytes
from core.paths import PROJECT_ROOT, UI_DIR

CSHARP_LAUNCHER_SOURCE = r"""
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

[assembly: AssemblyTitle("Apex · Beta 1 Core Ag-47")]
[assembly: AssemblyDescription("Apex (Core Ag-47) — Centro de Comando Personal, Finanzas y Studio Offline")]
[assembly: AssemblyCompany("Apex Systems")]
[assembly: AssemblyProduct("Apex · Beta 1 Core Ag-47")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

namespace AegisLauncher
{
    internal static class Program
    {
        private const string FallbackAppDir = @"__FALLBACK_PROJECT_DIR__";

        [DllImport("shell32.dll", SetLastError = true)]
        private static extern int SetCurrentProcessExplicitAppUserModelID([MarshalAs(UnmanagedType.LPWStr)] string AppID);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool AllowSetForegroundWindow(int dwProcessId);

        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern int GetWindowTextLength(IntPtr hWnd);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        private static IntPtr FindRunningAegisWindow()
        {
            IntPtr found = IntPtr.Zero;
            EnumWindows((hWnd, lParam) =>
            {
                if (!IsWindowVisible(hWnd)) return true;
                int len = GetWindowTextLength(hWnd);
                if (len <= 0 || len > 256) return true;
                System.Text.StringBuilder sb = new System.Text.StringBuilder(len + 1);
                GetWindowText(hWnd, sb, sb.Capacity);
                string title = sb.ToString().Trim();
                if (title.Equals("Apex", StringComparison.OrdinalIgnoreCase)
                    || title.StartsWith("Apex //", StringComparison.OrdinalIgnoreCase)
                    || title.Equals("AEGIS", StringComparison.OrdinalIgnoreCase)
                    || title.StartsWith("AEGIS //", StringComparison.OrdinalIgnoreCase))
                {
                    if (!title.Contains("Instalador") && !title.Contains("Setup"))
                    {
                        found = hWnd;
                        return false;
                    }
                }
                return true;
            }, IntPtr.Zero);
            return found;
        }

        private static string ResolvePythonw(string appDir)
        {
            string[] localCandidates = new string[]
            {
                Path.Combine(appDir, ".venv", "Scripts", "pythonw.exe"),
                Path.Combine(appDir, "venv", "Scripts", "pythonw.exe")
            };
            foreach (string candidate in localCandidates)
            {
                if (File.Exists(candidate))
                {
                    return candidate;
                }
            }

            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (!string.IsNullOrEmpty(localAppData))
            {
                string pyMgrDir = Path.Combine(localAppData, "Python");
                if (Directory.Exists(pyMgrDir))
                {
                    string[] dirs = Directory.GetDirectories(pyMgrDir, "pythoncore-*");
                    Array.Sort(dirs);
                    for (int i = dirs.Length - 1; i >= 0; i--)
                    {
                        string directPyw = Path.Combine(dirs[i], "pythonw.exe");
                        if (File.Exists(directPyw))
                        {
                            return directPyw;
                        }
                    }
                    string binPyw = Path.Combine(pyMgrDir, "bin", "pythonw.exe");
                    if (File.Exists(binPyw))
                    {
                        return binPyw;
                    }
                }

                string winAppsPyw = Path.Combine(localAppData, "Microsoft", "WindowsApps", "pyw.exe");
                if (File.Exists(winAppsPyw))
                {
                    return winAppsPyw;
                }
            }

            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
            foreach (string rawDir in pathEnv.Split(Path.PathSeparator))
            {
                string dir = rawDir.Trim();
                if (string.IsNullOrEmpty(dir)) continue;
                try
                {
                    string pyw = Path.Combine(dir, "pyw.exe");
                    if (File.Exists(pyw)) return pyw;
                    string pythonw = Path.Combine(dir, "pythonw.exe");
                    if (File.Exists(pythonw)) return pythonw;
                }
                catch
                {
                }
            }

            return "pythonw.exe";
        }

        private static string QuoteArg(string arg)
        {
            if (string.IsNullOrEmpty(arg)) return "\"\"";
            if (arg.IndexOf(' ') < 0 && arg.IndexOf('"') < 0) return arg;
            return "\"" + arg.Replace("\"", "\\\"") + "\"";
        }

        [STAThread]
        private static int Main(string[] args)
        {
            try
            {
                SetCurrentProcessExplicitAppUserModelID("aegis.terminal.1");
                AllowSetForegroundWindow(-1);
            }
            catch
            {
            }

            if (args == null || args.Length == 0)
            {
                IntPtr existingHwnd = FindRunningAegisWindow();
                if (existingHwnd != IntPtr.Zero)
                {
                    if (IsIconic(existingHwnd))
                    {
                        ShowWindow(existingHwnd, 9); // SW_RESTORE
                    }
                    else
                    {
                        ShowWindow(existingHwnd, 5); // SW_SHOW
                    }
                    SetForegroundWindow(existingHwnd);
                    return 0;
                }
            }

            string appDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            string mainPy = Path.Combine(appDir, "main.py");

            if (!File.Exists(mainPy) && !string.IsNullOrEmpty(FallbackAppDir) && Directory.Exists(FallbackAppDir))
            {
                string candidateMain = Path.Combine(FallbackAppDir, "main.py");
                if (File.Exists(candidateMain))
                {
                    appDir = FallbackAppDir;
                    mainPy = candidateMain;
                }
            }

            if (!File.Exists(mainPy))
            {
                MessageBox.Show(
                    "No se encontró 'main.py' en el directorio de la aplicación:\n" + appDir,
                    "AEGIS // TERMINAL — Error de Arranque",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 1;
            }

            string interpreter = ResolvePythonw(appDir);
            string joinedArgs = QuoteArg(mainPy);
            if (args != null && args.Length > 0)
            {
                for (int i = 0; i < args.Length; i++)
                {
                    joinedArgs += " " + QuoteArg(args[i]);
                }
            }

            try
            {
                // Importante: pythonw.exe / pyw.exe ya son subsistema GUI (sin consola).
                // Usar CreateNoWindow=true en Win32 inyecta STARTF_USESHOWWINDOW + SW_HIDE en STARTUPINFO,
                // lo que oculta la ventana principal de Qt en el primer ShowWindow.
                bool isGuiSubsystem = interpreter.EndsWith("w.exe", StringComparison.OrdinalIgnoreCase);
                ProcessStartInfo psi = new ProcessStartInfo
                {
                    FileName = interpreter,
                    Arguments = joinedArgs,
                    WorkingDirectory = appDir,
                    UseShellExecute = false,
                    CreateNoWindow = !isGuiSubsystem,
                    WindowStyle = ProcessWindowStyle.Normal
                };

                Process proc = Process.Start(psi);
                if (proc == null)
                {
                    throw new InvalidOperationException("No se pudo iniciar el proceso de Python.");
                }

                try
                {
                    AllowSetForegroundWindow(proc.Id);
                }
                catch
                {
                }

                if (proc.WaitForExit(900) && proc.ExitCode != 0)
                {
                    MessageBox.Show(
                        "AEGIS // TERMINAL finalizó prematuramente (código " + proc.ExitCode + ").\n\n" +
                        "Verifique las dependencias ejecutando 'AEGIS_Launcher.bat' o:\n" +
                        "pip install -r requirements.txt",
                        "AEGIS // TERMINAL — Diagnóstico",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Warning
                    );
                    return proc.ExitCode;
                }

                return 0;
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "No se pudo iniciar el intérprete de Python ('" + interpreter + "').\n\n" +
                    "Detalle: " + ex.Message + "\n\n" +
                    "Instale Python 3.11+ y ejecute 'AEGIS_Launcher.bat'.",
                    "AEGIS // TERMINAL — Intérprete no disponible",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 1;
            }
        }
    }
}
"""


def find_csc_compiler() -> Path:
    windir = Path(os.environ.get("WINDIR", r"C:\Windows"))
    candidates = [
        windir / "Microsoft.NET" / "Framework64" / "v4.0.30319" / "csc.exe",
        windir / "Microsoft.NET" / "Framework" / "v4.0.30319" / "csc.exe",
    ]
    for cand in candidates:
        if cand.exists():
            return cand
    raise FileNotFoundError("No se encontró el compilador nativo csc.exe de Windows.")


def build_native_launcher(output_exe: Path | None = None) -> Path:
    app = QGuiApplication.instance()
    if app is None:
        app = QGuiApplication(sys.argv)

    ico_path = UI_DIR / "aegis_terminal.ico"
    ico_path.parent.mkdir(parents=True, exist_ok=True)
    ico_path.write_bytes(build_ico_bytes())

    exe_path = output_exe or (PROJECT_ROOT / "AEGIS_Terminal.exe")
    csc = find_csc_compiler()

    with tempfile.TemporaryDirectory(prefix="aegis_launcher_build_") as tmp_dir:
        cs_file = Path(tmp_dir) / "AegisLauncher.cs"
        escaped_root = str(PROJECT_ROOT.resolve()).replace('"', '""')
        source_code = CSHARP_LAUNCHER_SOURCE.replace("__FALLBACK_PROJECT_DIR__", escaped_root)
        cs_file.write_text(source_code, encoding="utf-8-sig")

        cmd = [
            str(csc),
            "/nologo",
            "/optimize+",
            "/target:winexe",
            f"/out:{exe_path}",
            f"/win32icon:{ico_path}",
            "/reference:System.Windows.Forms.dll",
            str(cs_file),
        ]
        result = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if result.returncode != 0:
            raise RuntimeError(f"Error compilando AEGIS_Terminal.exe:\n{result.stdout}\n{result.stderr}")

    return exe_path


def create_desktop_shortcut(exe_path: Path) -> Path:
    ico_path = UI_DIR / "aegis_terminal.ico"
    ps_script = (
        "$desk = [Environment]::GetFolderPath('Desktop'); "
        "$lnk = Join-Path $desk 'AEGIS Terminal.lnk'; "
        "$ws = New-Object -ComObject WScript.Shell; "
        "$s = $ws.CreateShortcut($lnk); "
        f"$s.TargetPath = '{exe_path}'; "
        f"$s.WorkingDirectory = '{PROJECT_ROOT}'; "
        f"$s.IconLocation = '{ico_path},0'; "
        "$s.Description = 'AEGIS // TERMINAL v1.0'; "
        "$s.Save(); "
        "Write-Output $lnk"
    )
    res = subprocess.run(
        ["powershell", "-NoProfile", "-NonInteractive", "-Command", ps_script],
        capture_output=True,
        text=True,
        check=True,
    )
    resolved = res.stdout.strip()
    return Path(resolved) if resolved else (Path.home() / "Desktop" / "AEGIS Terminal.lnk")


def main() -> None:
    parser = argparse.ArgumentParser(description="Genera el launcher nativo AEGIS_Terminal.exe.")
    parser.add_argument(
        "--desktop-shortcut",
        action="store_true",
        help="Crea además un acceso directo en el Escritorio de Windows.",
    )
    args = parser.parse_args()

    exe = build_native_launcher()
    print(f"Launcher nativo compilado exitosamente: {exe}")
    if args.desktop_shortcut:
        lnk = create_desktop_shortcut(exe)
        print(f"Acceso directo creado en Escritorio: {lnk}")


if __name__ == "__main__":
    main()
