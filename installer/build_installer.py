"""Generador de paquete standalone (PyInstaller) e Instalador nativo para Windows (AEGIS_Setup.exe)."""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

_SCRIPT_DIR = Path(__file__).resolve().parent
_ROOT = _SCRIPT_DIR.parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from PySide6.QtGui import QGuiApplication

from core.icon_gen import _qimage_to_png_bytes, _render_icon_frame, build_ico_bytes
from core.strata_icon import ensure_strata_doc_icon

APP_NAME = "Apex"
APP_EXE_NAME = "AEGIS_Terminal.exe"
APP_VERSION = "1.8.0"
APP_PUBLISHER = "Apex Systems"
UNINSTALL_REG_KEY = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\AEGIS_Terminal"

INSTALLER_CSHARP_SOURCE = r"""
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Apex — Instalador")]
[assembly: AssemblyDescription("Instalador para Windows de Apex")]
[assembly: AssemblyCompany("Apex Systems")]
[assembly: AssemblyProduct("Apex")]
[assembly: AssemblyVersion("1.8.0.0")]
[assembly: AssemblyFileVersion("1.8.0.0")]

namespace AegisSetup
{
    internal static class NativeMethods
    {
        [DllImport("shell32.dll", SetLastError = true)]
        public static extern int SetCurrentProcessExplicitAppUserModelID([MarshalAs(UnmanagedType.LPWStr)] string AppID);

        [DllImport("shell32.dll")]
        public static extern void SHChangeNotify(int wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);

        [DllImport("dwmapi.dll")]
        public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        [DllImport("user32.dll")]
        public static extern bool ReleaseCapture();

        [DllImport("user32.dll")]
        public static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

        public const int WM_NCLBUTTONDOWN = 0x00A1;
        public const int HTCAPTION = 2;
    }

    internal static class InstallerCore
    {
        public const string AppName = "Apex";
        public const string AppExe = "AEGIS_Terminal.exe";
        public const string AppVersion = "1.8.0";
        public const string Publisher = "Apex Systems";
        public const string UninstallRegSubKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\AEGIS_Terminal";

        public static string DefaultInstallDir()
        {
            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            return Path.Combine(localAppData, "Programs", "Apex");
        }

        public static void CreateShortcut(string shortcutPath, string targetPath, string workingDir, string iconPath, string description)
        {
            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType == null) return;
            object shell = Activator.CreateInstance(shellType);
            try
            {
                object sc = shellType.InvokeMember(
                    "CreateShortcut",
                    BindingFlags.InvokeMethod,
                    null,
                    shell,
                    new object[] { shortcutPath }
                );
                if (sc == null) return;
                Type scType = sc.GetType();
                scType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, sc, new object[] { targetPath });
                scType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, sc, new object[] { workingDir });
                if (File.Exists(iconPath))
                {
                    scType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, sc, new object[] { iconPath + ",0" });
                }
                scType.InvokeMember("Description", BindingFlags.SetProperty, null, sc, new object[] { description });
                scType.InvokeMember("Save", BindingFlags.InvokeMethod, null, sc, null);
                Marshal.FinalReleaseComObject(sc);
            }
            finally
            {
                Marshal.FinalReleaseComObject(shell);
            }
        }

        public static string ClassifyOptionalModule(string relPath)
        {
            string n = (relPath ?? string.Empty).Replace('/', '\\');
            if (n.StartsWith("_internal\\", StringComparison.OrdinalIgnoreCase))
            {
                n = n.Substring("_internal\\".Length);
            }
            if (n.StartsWith("apps\\strata\\", StringComparison.OrdinalIgnoreCase)
                || string.Equals(n, "strata_doc.ico", StringComparison.OrdinalIgnoreCase))
            {
                return "strata";
            }
            if (string.Equals(n, "ui\\js\\modules\\treasury.js", StringComparison.OrdinalIgnoreCase)
                || n.StartsWith("ui\\js\\modules\\finances\\", StringComparison.OrdinalIgnoreCase)
                || string.Equals(n, "ui\\vendor\\echarts.min.js", StringComparison.OrdinalIgnoreCase)
                || n.StartsWith("ui\\vendor\\echarts\\", StringComparison.OrdinalIgnoreCase)
                || string.Equals(n, "ui\\js\\workers\\finance-worker.js", StringComparison.OrdinalIgnoreCase))
            {
                return "finance";
            }
            if (string.Equals(n, "ui\\js\\modules\\command.js", StringComparison.OrdinalIgnoreCase)
                || string.Equals(n, "ui\\js\\modules\\missions.js", StringComparison.OrdinalIgnoreCase)
                || string.Equals(n, "ui\\js\\modules\\growth-timeline.js", StringComparison.OrdinalIgnoreCase))
            {
                return "growth";
            }
            if (string.Equals(n, "ui\\js\\modules\\codex.js", StringComparison.OrdinalIgnoreCase))
            {
                return "wiki";
            }
            if (string.Equals(n, "ui\\js\\modules\\atlas.js", StringComparison.OrdinalIgnoreCase)
                || string.Equals(n, "ui\\js\\modules\\media-roulette.js", StringComparison.OrdinalIgnoreCase)
                || n.StartsWith("ui\\vendor\\spin-wheel\\", StringComparison.OrdinalIgnoreCase))
            {
                return "entertainment";
            }
            return "core";
        }

        public static void InstallPayload(
            string targetDir,
            bool createDesktopShortcut,
            bool createStartMenuShortcut,
            IProgress<Tuple<int, string>> progress,
            bool registerUninstall = true,
            bool installStrata = true,
            bool installWiki = true,
            bool installFinance = true,
            bool installGrowth = true,
            bool installEntertainment = true,
            bool hardStripOptional = true)
        {
            targetDir = Path.GetFullPath(targetDir.Trim().Trim('"'));
            Directory.CreateDirectory(targetDir);

            using (Stream resStream = Assembly.GetExecutingAssembly().GetManifestResourceStream("AEGIS_Payload.zip"))
            {
                if (resStream == null)
                {
                    throw new InvalidOperationException("No se encontró el paquete embebido AEGIS_Payload.zip.");
                }

                using (ZipArchive archive = new ZipArchive(resStream, ZipArchiveMode.Read))
                {
                    int total = Math.Max(1, archive.Entries.Count);
                    int done = 0;
                    string rootFull = Path.GetFullPath(targetDir);
                    if (!rootFull.EndsWith(Path.DirectorySeparatorChar.ToString()))
                    {
                        rootFull += Path.DirectorySeparatorChar;
                    }

                    foreach (ZipArchiveEntry entry in archive.Entries)
                    {
                        string rel = entry.FullName.Replace('/', Path.DirectorySeparatorChar);
                        string destPath = Path.GetFullPath(Path.Combine(targetDir, rel));
                        if (!destPath.StartsWith(rootFull, StringComparison.OrdinalIgnoreCase)
                            && !string.Equals(destPath, targetDir, StringComparison.OrdinalIgnoreCase))
                        {
                            throw new InvalidOperationException("Ruta inválida en el archivo de instalación: " + entry.FullName);
                        }

                        if (string.IsNullOrEmpty(entry.Name) || rel.EndsWith(Path.DirectorySeparatorChar.ToString()))
                        {
                            Directory.CreateDirectory(destPath);
                        }
                        else
                        {
                            string[] segs = rel.Split(new[] { Path.DirectorySeparatorChar }, StringSplitOptions.RemoveEmptyEntries);
                            if (segs.Length > 0 && string.Equals(segs[0], "data", StringComparison.OrdinalIgnoreCase))
                            {
                                continue;
                            }
                            if (hardStripOptional)
                            {
                                string modTag = ClassifyOptionalModule(rel);
                                bool skipEntry =
                                    (modTag == "strata" && !installStrata)
                                    || (modTag == "finance" && !installFinance)
                                    || (modTag == "growth" && !installGrowth)
                                    || (modTag == "wiki" && !installWiki)
                                    || (modTag == "entertainment" && !installEntertainment);
                                if (skipEntry)
                                {
                                    done++;
                                    continue;
                                }
                            }
                            string parentDir = Path.GetDirectoryName(destPath);
                            if (!string.IsNullOrEmpty(parentDir))
                            {
                                Directory.CreateDirectory(parentDir);
                            }
                            entry.ExtractToFile(destPath, true);
                        }

                        done++;
                        int pct = Math.Min(92, (int)Math.Round((done * 90.0) / total));
                        if (progress != null && (done % 15 == 0 || done == total))
                        {
                            progress.Report(Tuple.Create(pct, "Instalando archivos (" + done + "/" + total + ")..."));
                        }
                    }
                }
            }

            if (progress != null) progress.Report(Tuple.Create(95, "Configurando accesos directos y desinstalador..."));

            string exePath = Path.Combine(targetDir, AppExe);
            string iconPath = Path.Combine(targetDir, "aegis_terminal.ico");
            string uninstallExe = Path.Combine(targetDir, "Uninstall_Apex.exe");

            try
            {
                string noStrataFlag = Path.Combine(targetDir, "no_strata.flag");
                if (!hardStripOptional || installStrata) { if (File.Exists(noStrataFlag)) File.Delete(noStrataFlag); }
                else
                {
                    File.WriteAllText(noStrataFlag, "1");
                    foreach (string sDir in new[] { Path.Combine(targetDir, "_internal", "apps", "strata"), Path.Combine(targetDir, "apps", "strata") })
                    {
                        try { if (Directory.Exists(sDir)) Directory.Delete(sDir, true); } catch { }
                    }
                    try { string sIco = Path.Combine(targetDir, "strata_doc.ico"); if (File.Exists(sIco)) File.Delete(sIco); } catch { }
                }

                string noWikiFlag = Path.Combine(targetDir, "no_wiki.flag");
                if (!hardStripOptional || installWiki) { if (File.Exists(noWikiFlag)) File.Delete(noWikiFlag); }
                else
                {
                    File.WriteAllText(noWikiFlag, "1");
                    foreach (string wFile in new[] {
                        Path.Combine(targetDir, "_internal", "ui", "js", "modules", "codex.js"),
                        Path.Combine(targetDir, "ui", "js", "modules", "codex.js")
                    })
                    {
                        try { if (File.Exists(wFile)) File.Delete(wFile); } catch { }
                    }
                }

                string noEntFlag = Path.Combine(targetDir, "no_entertainment.flag");
                if (!hardStripOptional || installEntertainment) { if (File.Exists(noEntFlag)) File.Delete(noEntFlag); }
                else
                {
                    File.WriteAllText(noEntFlag, "1");
                    foreach (string eFile in new[] {
                        Path.Combine(targetDir, "_internal", "ui", "js", "modules", "atlas.js"),
                        Path.Combine(targetDir, "ui", "js", "modules", "atlas.js"),
                        Path.Combine(targetDir, "_internal", "ui", "js", "modules", "media-roulette.js"),
                        Path.Combine(targetDir, "ui", "js", "modules", "media-roulette.js")
                    })
                    {
                        try { if (File.Exists(eFile)) File.Delete(eFile); } catch { }
                    }
                }

                string noFinFlag = Path.Combine(targetDir, "no_finance.flag");
                if (!hardStripOptional || installFinance) { if (File.Exists(noFinFlag)) File.Delete(noFinFlag); }
                else
                {
                    File.WriteAllText(noFinFlag, "1");
                    foreach (string fFile in new[] {
                        Path.Combine(targetDir, "_internal", "ui", "js", "modules", "treasury.js"),
                        Path.Combine(targetDir, "ui", "js", "modules", "treasury.js"),
                        Path.Combine(targetDir, "_internal", "ui", "vendor", "echarts.min.js"),
                        Path.Combine(targetDir, "ui", "vendor", "echarts.min.js"),
                        Path.Combine(targetDir, "_internal", "ui", "js", "workers", "finance-worker.js"),
                        Path.Combine(targetDir, "ui", "js", "workers", "finance-worker.js")
                    })
                    {
                        try { if (File.Exists(fFile)) File.Delete(fFile); } catch { }
                    }
                    foreach (string fDir in new[] {
                        Path.Combine(targetDir, "_internal", "ui", "js", "modules", "finances"),
                        Path.Combine(targetDir, "ui", "js", "modules", "finances"),
                        Path.Combine(targetDir, "_internal", "ui", "vendor", "echarts"),
                        Path.Combine(targetDir, "ui", "vendor", "echarts")
                    })
                    {
                        try { if (Directory.Exists(fDir)) Directory.Delete(fDir, true); } catch { }
                    }
                }

                string noGrowthFlag = Path.Combine(targetDir, "no_growth.flag");
                if (!hardStripOptional || installGrowth) { if (File.Exists(noGrowthFlag)) File.Delete(noGrowthFlag); }
                else
                {
                    File.WriteAllText(noGrowthFlag, "1");
                    foreach (string gFile in new[] {
                        Path.Combine(targetDir, "_internal", "ui", "js", "modules", "command.js"),
                        Path.Combine(targetDir, "ui", "js", "modules", "command.js"),
                        Path.Combine(targetDir, "_internal", "ui", "js", "modules", "missions.js"),
                        Path.Combine(targetDir, "ui", "js", "modules", "missions.js"),
                        Path.Combine(targetDir, "_internal", "ui", "js", "modules", "growth-timeline.js"),
                        Path.Combine(targetDir, "ui", "js", "modules", "growth-timeline.js")
                    })
                    {
                        try { if (File.Exists(gFile)) File.Delete(gFile); } catch { }
                    }
                }
            }
            catch { }

            // Guardar selección inicial de módulos SOLO en instalación limpia (jamás sobrescribe datos existentes en %APPDATA%\Apex ni %APPDATA%\AEGIS)
            try
            {
                string roamingRoot = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
                string appDataRoot = Path.Combine(roamingRoot, "Apex");
                string legacyAegisRoot = Path.Combine(roamingRoot, "AEGIS");
                string existingCfg = Path.Combine(appDataRoot, "config.json");
                string existingState = Path.Combine(appDataRoot, "command_state.json");
                string legacyCfg = Path.Combine(legacyAegisRoot, "config.json");
                string legacyState = Path.Combine(legacyAegisRoot, "command_state.json");
                if (!File.Exists(existingCfg) && !File.Exists(existingState) && !File.Exists(legacyCfg) && !File.Exists(legacyState))
                {
                    Directory.CreateDirectory(appDataRoot);
                    string seedJson = string.Format(
                        System.Globalization.CultureInfo.InvariantCulture,
                        "{{\"finance\":{0},\"growth\":{1},\"entertainment\":{2},\"wiki\":{3},\"strata\":{4},\"source\":\"installer\"}}",
                        installFinance ? "true" : "false",
                        installGrowth ? "true" : "false",
                        installEntertainment ? "true" : "false",
                        installWiki ? "true" : "false",
                        installStrata ? "true" : "false"
                    );
                    File.WriteAllText(Path.Combine(appDataRoot, "initial_modules.json"), seedJson, System.Text.Encoding.UTF8);
                }
            }
            catch { }

            string selfExe = Assembly.GetExecutingAssembly().Location;
            if (!File.Exists(uninstallExe) && File.Exists(selfExe))
            {
                try
                {
                    if (!string.Equals(Path.GetFullPath(selfExe), Path.GetFullPath(uninstallExe), StringComparison.OrdinalIgnoreCase))
                    {
                        File.Copy(selfExe, uninstallExe, true);
                    }
                }
                catch { }
            }

            long totalBytes = 0;
            try
            {
                foreach (string f in Directory.EnumerateFiles(targetDir, "*", SearchOption.AllDirectories))
                {
                    try { totalBytes += new FileInfo(f).Length; } catch { }
                }
            }
            catch { }
            int estimatedSizeKb = Math.Max(1024, (int)(totalBytes / 1024L));

            string desktopSc = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Apex.lnk");
            string startMenuDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Apex");
            string startSc = Path.Combine(startMenuDir, "Apex.lnk");
            string startUninstallSc = Path.Combine(startMenuDir, "Desinstalar Apex.lnk");

            if (createDesktopShortcut)
            {
                CreateShortcut(desktopSc, exePath, targetDir, iconPath, "Apex — Finanzas, Desarrollo Personal y Studio");
            }
            if (createStartMenuShortcut)
            {
                Directory.CreateDirectory(startMenuDir);
                CreateShortcut(startSc, exePath, targetDir, iconPath, "Apex — Finanzas, Desarrollo Personal y Studio");
                if (File.Exists(uninstallExe))
                {
                    CreateShortcut(startUninstallSc, uninstallExe, targetDir, iconPath, "Desinstalar Apex");
                }
            }

            if (registerUninstall)
            {
                using (RegistryKey key = Registry.CurrentUser.CreateSubKey(UninstallRegSubKey))
                {
                    if (key != null)
                    {
                        key.SetValue("DisplayName", AppName);
                        key.SetValue("DisplayVersion", AppVersion);
                        key.SetValue("Publisher", Publisher);
                        key.SetValue("InstallLocation", targetDir);
                        key.SetValue("EstimatedSize", estimatedSizeKb, RegistryValueKind.DWord);
                        if (File.Exists(selfExe) && !string.Equals(Path.GetFileName(selfExe), "Uninstall_Apex.exe", StringComparison.OrdinalIgnoreCase))
                        {
                            key.SetValue("SetupSourcePath", selfExe);
                        }
                        if (File.Exists(iconPath))
                        {
                            key.SetValue("DisplayIcon", iconPath);
                        }
                        if (File.Exists(uninstallExe))
                        {
                            key.SetValue("UninstallString", "\"" + uninstallExe + "\" /UNINSTALL /DIR=\"" + targetDir + "\"");
                        }
                        key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                        key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                    }
                }

                if (installStrata)
                {
                    string openCmd = "\"" + exePath + "\" \"%1\"";
                    using (RegistryKey extKey = Registry.CurrentUser.CreateSubKey(@"Software\Classes\.strata"))
                    {
                        if (extKey != null)
                        {
                            extKey.SetValue(string.Empty, "Strata.Project");
                            extKey.SetValue("Content Type", "application/x-strata-project");
                        }
                    }
                    using (RegistryKey owpKey = Registry.CurrentUser.CreateSubKey(@"Software\Classes\.strata\OpenWithProgids"))
                    {
                        if (owpKey != null) owpKey.SetValue("Strata.Project", string.Empty);
                    }
                    using (RegistryKey progKey = Registry.CurrentUser.CreateSubKey(@"Software\Classes\Strata.Project"))
                    {
                        if (progKey != null) progKey.SetValue(string.Empty, "Proyecto de Apex Strata");
                    }
                    string strataDocIcon = Path.Combine(targetDir, "strata_doc.ico");
                    string strataDefaultIcon = File.Exists(strataDocIcon) ? strataDocIcon : iconPath;
                    if (File.Exists(strataDefaultIcon))
                    {
                        using (RegistryKey icoKey = Registry.CurrentUser.CreateSubKey(@"Software\Classes\Strata.Project\DefaultIcon"))
                        {
                            if (icoKey != null) icoKey.SetValue(string.Empty, "\"" + strataDefaultIcon + "\",0");
                        }
                    }
                    using (RegistryKey cmdKey = Registry.CurrentUser.CreateSubKey(@"Software\Classes\Strata.Project\shell\open\command"))
                    {
                        if (cmdKey != null) cmdKey.SetValue(string.Empty, openCmd);
                    }
                    using (RegistryKey appCmdKey = Registry.CurrentUser.CreateSubKey(@"Software\Classes\Applications\AEGIS_Terminal.exe\shell\open\command"))
                    {
                        if (appCmdKey != null) appCmdKey.SetValue(string.Empty, openCmd);
                    }
                }
                else
                {
                    string installedStrataDir = Path.Combine(targetDir, "_internal", "apps", "strata");
                    try { if (Directory.Exists(installedStrataDir)) Directory.Delete(installedStrataDir, true); } catch { }
                    string installedStrataIco = Path.Combine(targetDir, "strata_doc.ico");
                    try { if (File.Exists(installedStrataIco)) File.Delete(installedStrataIco); } catch { }
                }
                try { NativeMethods.SHChangeNotify(0x08000000, 0x0000, IntPtr.Zero, IntPtr.Zero); } catch { }
            }

            if (progress != null) progress.Report(Tuple.Create(100, "Instalación completada correctamente."));
        }

        public static void Uninstall(string targetDir)
        {
            if (string.IsNullOrWhiteSpace(targetDir))
            {
                try
                {
                    using (RegistryKey key = Registry.CurrentUser.OpenSubKey(UninstallRegSubKey))
                    {
                        if (key != null)
                        {
                            targetDir = Convert.ToString(key.GetValue("InstallLocation")) ?? string.Empty;
                        }
                    }
                }
                catch
                {
                }
            }
            if (string.IsNullOrWhiteSpace(targetDir))
            {
                targetDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
            }

            try
            {
                foreach (Process proc in Process.GetProcessesByName("AEGIS_Terminal"))
                {
                    try { proc.Kill(); proc.WaitForExit(3000); } catch { }
                }
            }
            catch { }

            string desktopSc = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "AEGIS Terminal.lnk");
            string desktopScApex = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Apex.lnk");
            string startMenuDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "AEGIS Terminal");
            string startMenuApexDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Apex");
            try { if (File.Exists(desktopSc)) File.Delete(desktopSc); } catch { }
            try { if (File.Exists(desktopScApex)) File.Delete(desktopScApex); } catch { }
            try { if (Directory.Exists(startMenuDir)) Directory.Delete(startMenuDir, true); } catch { }
            try { if (Directory.Exists(startMenuApexDir)) Directory.Delete(startMenuApexDir, true); } catch { }
            try
            {
                using (RegistryKey runKey = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true))
                {
                    if (runKey != null) runKey.DeleteValue("Apex", false);
                }
            }
            catch { }
            try { Registry.CurrentUser.DeleteSubKeyTree(UninstallRegSubKey, false); } catch { }
            try { Registry.CurrentUser.DeleteSubKeyTree(@"Software\Classes\.strata", false); } catch { }
            try { Registry.CurrentUser.DeleteSubKeyTree(@"Software\Classes\Strata.Project", false); } catch { }
            try { NativeMethods.SHChangeNotify(0x08000000, 0x0000, IntPtr.Zero, IntPtr.Zero); } catch { }

            if (!string.IsNullOrWhiteSpace(targetDir) && Directory.Exists(targetDir))
            {
                // Protección estricta anti-desinstalación: JAMÁS borrar %APPDATA%\Apex ni la carpeta espejo externa
                string selfDir = Path.GetFullPath(targetDir).TrimEnd(Path.DirectorySeparatorChar);
                string appDataApex = Path.GetFullPath(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Apex")).TrimEnd(Path.DirectorySeparatorChar);
                string mirrorDefault = Path.GetFullPath(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Apex_Respaldos")).TrimEnd(Path.DirectorySeparatorChar);
                bool isProtectedUserData =
                    string.Equals(selfDir, appDataApex, StringComparison.OrdinalIgnoreCase) ||
                    selfDir.StartsWith(appDataApex + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(selfDir, mirrorDefault, StringComparison.OrdinalIgnoreCase) ||
                    selfDir.StartsWith(mirrorDefault + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase);
                if (isProtectedUserData)
                {
                    return;
                }
                string curExe = Path.GetFullPath(Assembly.GetExecutingAssembly().Location);
                foreach (string entry in Directory.GetFileSystemEntries(selfDir))
                {
                    try
                    {
                        if (string.Equals(Path.GetFullPath(entry), curExe, StringComparison.OrdinalIgnoreCase)) continue;
                        if (Directory.Exists(entry)) Directory.Delete(entry, true);
                        else File.Delete(entry);
                    }
                    catch { }
                }
                try
                {
                    ProcessStartInfo psi = new ProcessStartInfo
                    {
                        FileName = "cmd.exe",
                        Arguments = "/c ping 127.0.0.1 -n 3 > nul & rmdir /s /q \"" + selfDir + "\"",
                        WindowStyle = ProcessWindowStyle.Hidden,
                        CreateNoWindow = true,
                        UseShellExecute = false
                    };
                    Process.Start(psi);
                }
                catch { }
            }
        }
    }

    internal static class DrawUtil
    {
        public static GraphicsPath CreateRoundedRect(Rectangle bounds, int radius)
        {
            GraphicsPath path = new GraphicsPath();
            int d = radius * 2;
            if (d <= 0)
            {
                path.AddRectangle(bounds);
                return path;
            }
            Rectangle arc = new Rectangle(bounds.Location, new Size(d, d));
            path.AddArc(arc, 180, 90);
            arc.X = bounds.Right - d;
            path.AddArc(arc, 270, 90);
            arc.Y = bounds.Bottom - d;
            path.AddArc(arc, 0, 90);
            arc.X = bounds.Left;
            path.AddArc(arc, 90, 90);
            path.CloseFigure();
            return path;
        }

        public static Image LoadEmbeddedImage(string resourceName)
        {
            try
            {
                Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(resourceName);
                if (stream == null) return null;
                return Image.FromStream(stream);
            }
            catch
            {
                return null;
            }
        }
    }

    internal sealed class ModuleCardControl : Control
    {
        private bool _checked = true;
        private bool _locked = false;
        private bool _hovered = false;
        private Image _icon;
        private string _title = string.Empty;
        private string _description = string.Empty;
        private string _badgeText = string.Empty;

        public event EventHandler CheckedChanged;

        public ModuleCardControl()
        {
            SetStyle(
                ControlStyles.AllPaintingInWmPaint
                | ControlStyles.OptimizedDoubleBuffer
                | ControlStyles.ResizeRedraw
                | ControlStyles.UserPaint
                | ControlStyles.SupportsTransparentBackColor,
                true
            );
            Size = new Size(508, 68);
            BackColor = Color.FromArgb(11, 12, 16);
            Cursor = Cursors.Hand;
        }

        public bool Checked
        {
            get { return _checked; }
            set
            {
                bool next = _locked ? true : value;
                if (_checked != next)
                {
                    _checked = next;
                    Invalidate();
                    if (CheckedChanged != null) CheckedChanged(this, EventArgs.Empty);
                }
            }
        }

        public bool Locked
        {
            get { return _locked; }
            set
            {
                _locked = value;
                if (_locked) _checked = true;
                Cursor = _locked ? Cursors.Default : Cursors.Hand;
                Invalidate();
            }
        }

        public Image CardIcon
        {
            get { return _icon; }
            set { _icon = value; Invalidate(); }
        }

        public string Title
        {
            get { return _title; }
            set { _title = value ?? string.Empty; Invalidate(); }
        }

        public string Description
        {
            get { return _description; }
            set { _description = value ?? string.Empty; Invalidate(); }
        }

        public string BadgeText
        {
            get { return _badgeText; }
            set { _badgeText = value ?? string.Empty; Invalidate(); }
        }

        protected override void OnMouseEnter(EventArgs e)
        {
            base.OnMouseEnter(e);
            _hovered = true;
            Invalidate();
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            base.OnMouseLeave(e);
            _hovered = false;
            Invalidate();
        }

        protected override void OnClick(EventArgs e)
        {
            base.OnClick(e);
            if (!Enabled || _locked) return;
            Checked = !_checked;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;

            Rectangle cardRect = new Rectangle(1, 1, Width - 3, Height - 3);
            Color fill = (_hovered && Enabled)
                ? Color.FromArgb(27, 31, 46)
                : (_checked ? Color.FromArgb(20, 23, 32) : Color.FromArgb(16, 18, 25));
            Color border = _checked
                ? (_hovered && !_locked ? Color.FromArgb(148, 124, 255) : Color.FromArgb(124, 92, 255))
                : Color.FromArgb(38, 43, 60);

            using (GraphicsPath path = DrawUtil.CreateRoundedRect(cardRect, 14))
            using (SolidBrush bgBrush = new SolidBrush(fill))
            using (Pen borderPen = new Pen(border, _checked ? 1.25f : 1.0f))
            {
                g.FillPath(bgBrush, path);
                g.DrawPath(borderPen, path);
            }

            Rectangle iconBox = new Rectangle(16, 15, 38, 38);
            using (GraphicsPath icoBg = DrawUtil.CreateRoundedRect(iconBox, 10))
            using (SolidBrush icoBrush = new SolidBrush(Color.FromArgb(30, 35, 50)))
            {
                g.FillPath(icoBrush, icoBg);
            }
            if (_icon != null)
            {
                g.DrawImage(_icon, new Rectangle(21, 20, 28, 28));
            }

            int rightReserve = _locked ? 96 : 50;
            int textLeft = 66;
            int textWidth = Math.Max(120, Width - textLeft - rightReserve);

            using (Font titleFont = new Font("Segoe UI", 10.2f, FontStyle.Bold))
            using (SolidBrush titleBrush = new SolidBrush(_checked ? Color.FromArgb(248, 250, 252) : Color.FromArgb(176, 184, 200)))
            using (StringFormat sf = new StringFormat { Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap })
            {
                g.DrawString(_title, titleFont, titleBrush, new RectangleF(textLeft, 13, textWidth, 22), sf);
            }

            using (Font descFont = new Font("Segoe UI", 8.5f, FontStyle.Regular))
            using (SolidBrush descBrush = new SolidBrush(Color.FromArgb(148, 163, 184)))
            using (StringFormat sf = new StringFormat { Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap })
            {
                g.DrawString(_description, descFont, descBrush, new RectangleF(textLeft, 36, textWidth, 20), sf);
            }

            if (_locked)
            {
                string pill = string.IsNullOrEmpty(_badgeText) ? "Incluido" : _badgeText;
                Rectangle pillRect = new Rectangle(Width - 88, 21, 70, 26);
                using (GraphicsPath pillPath = DrawUtil.CreateRoundedRect(pillRect, 13))
                using (SolidBrush pillBg = new SolidBrush(Color.FromArgb(40, 124, 92, 255)))
                using (SolidBrush pillText = new SolidBrush(Color.FromArgb(196, 181, 253)))
                using (Font pillFont = new Font("Segoe UI", 8.2f, FontStyle.Bold))
                using (StringFormat centerSf = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center })
                {
                    g.FillPath(pillBg, pillPath);
                    g.DrawString(pill, pillFont, pillText, pillRect, centerSf);
                }
            }
            else
            {
                Rectangle chkRect = new Rectangle(Width - 42, 22, 24, 24);
                using (SolidBrush chkBg = new SolidBrush(_checked ? Color.FromArgb(124, 92, 255) : Color.FromArgb(26, 30, 44)))
                using (Pen chkBorder = new Pen(_checked ? Color.FromArgb(124, 92, 255) : Color.FromArgb(72, 82, 108), 1.4f))
                {
                    g.FillEllipse(chkBg, chkRect);
                    g.DrawEllipse(chkBorder, chkRect);
                }
                if (_checked)
                {
                    using (Pen tickPen = new Pen(Color.White, 2.1f) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round })
                    {
                        g.DrawLines(tickPen, new PointF[]
                        {
                            new PointF(chkRect.X + 6.5f, chkRect.Y + 12.2f),
                            new PointF(chkRect.X + 10.5f, chkRect.Y + 16.0f),
                            new PointF(chkRect.X + 17.5f, chkRect.Y + 8.5f)
                        });
                    }
                }
            }
        }
    }

    internal sealed class CapsuleProgressBar : Control
    {
        private int _value = 0;

        public CapsuleProgressBar()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw | ControlStyles.UserPaint, true);
            Size = new Size(508, 10);
        }

        public int Value
        {
            get { return _value; }
            set
            {
                int clamped = Math.Max(0, Math.Min(100, value));
                if (_value != clamped)
                {
                    _value = clamped;
                    Invalidate();
                }
            }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle track = new Rectangle(0, 0, Width - 1, Height - 1);
            using (GraphicsPath trackPath = DrawUtil.CreateRoundedRect(track, Math.Max(2, (Height - 1) / 2)))
            using (SolidBrush trackBrush = new SolidBrush(Color.FromArgb(26, 30, 43)))
            {
                g.FillPath(trackBrush, trackPath);
                if (_value > 0)
                {
                    int fillW = Math.Max(Height, (int)Math.Round((Width - 1) * (_value / 100.0)));
                    Rectangle fillRect = new Rectangle(0, 0, Math.Min(Width - 1, fillW), Height - 1);
                    using (GraphicsPath fillPath = DrawUtil.CreateRoundedRect(fillRect, Math.Max(2, (Height - 1) / 2)))
                    using (LinearGradientBrush grad = new LinearGradientBrush(
                        fillRect,
                        Color.FromArgb(124, 92, 255),
                        Color.FromArgb(34, 211, 238),
                        LinearGradientMode.Horizontal))
                    {
                        g.FillPath(grad, fillPath);
                    }
                }
            }
        }
    }

    internal sealed class ModernActionButton : Control
    {
        private bool _hovered = false;
        private bool _primary = true;
        private string _label = string.Empty;

        public ModernActionButton(bool primary, string label)
        {
            _primary = primary;
            _label = label ?? string.Empty;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw | ControlStyles.UserPaint, true);
            Cursor = Cursors.Hand;
            Size = new Size(132, 38);
        }

        public string LabelText
        {
            get { return _label; }
            set { _label = value ?? string.Empty; Invalidate(); }
        }

        protected override void OnMouseEnter(EventArgs e)
        {
            base.OnMouseEnter(e);
            _hovered = true;
            Invalidate();
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            base.OnMouseLeave(e);
            _hovered = false;
            Invalidate();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
            Rectangle rect = new Rectangle(0, 0, Width - 1, Height - 1);

            using (GraphicsPath path = DrawUtil.CreateRoundedRect(rect, 11))
            {
                if (_primary)
                {
                    Color c1 = !Enabled
                        ? Color.FromArgb(52, 46, 88)
                        : (_hovered ? Color.FromArgb(140, 112, 255) : Color.FromArgb(124, 92, 255));
                    Color c2 = !Enabled
                        ? Color.FromArgb(44, 38, 72)
                        : (_hovered ? Color.FromArgb(105, 76, 250) : Color.FromArgb(91, 61, 245));
                    using (LinearGradientBrush grad = new LinearGradientBrush(rect, c1, c2, LinearGradientMode.Horizontal))
                    {
                        g.FillPath(grad, path);
                    }
                }
                else
                {
                    Color bg = _hovered ? Color.FromArgb(30, 35, 50) : Color.FromArgb(20, 23, 32);
                    using (SolidBrush br = new SolidBrush(bg))
                    using (Pen borderPen = new Pen(Color.FromArgb(44, 51, 72), 1.0f))
                    {
                        g.FillPath(br, path);
                        g.DrawPath(borderPen, path);
                    }
                }
            }

            using (Font f = new Font("Segoe UI", 9.6f, _primary ? FontStyle.Bold : FontStyle.Regular))
            using (SolidBrush txtBr = new SolidBrush(_primary ? Color.White : Color.FromArgb(203, 213, 225)))
            using (StringFormat sf = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center })
            {
                g.DrawString(_label, f, txtBr, rect, sf);
            }
        }
    }

    internal sealed class InstallerForm : Form
    {
        private readonly Image _logoImage;
        private readonly ModuleCardControl _cardFinance;
        private readonly ModuleCardControl _cardGrowth;
        private readonly ModuleCardControl _cardMediaWiki;
        private readonly ModuleCardControl _cardStrata;
        private readonly Label _btnToggleAdvanced;
        private readonly Label _diskHintLabel;
        private readonly Panel _advancedPanel;
        private readonly TextBox _dirBox;
        private readonly Button _btnBrowse;
        private readonly CheckBox _chkDesktop;
        private readonly CheckBox _chkStartMenu;
        private readonly CheckBox _chkLaunch;
        private readonly CapsuleProgressBar _progress;
        private readonly Label _statusLabel;
        private readonly ModernActionButton _btnInstall;
        private readonly ModernActionButton _btnCancel;
        private readonly Button _btnMin;
        private readonly Button _btnClose;
        private bool _advancedExpanded = false;
        private bool _isInstalling = false;
        private long _strataBytes = 0;

        public InstallerForm()
        {
            Text = "Instalador de Apex";
            FormBorderStyle = FormBorderStyle.None;
            MaximizeBox = false;
            MinimizeBox = true;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(560, 540);
            BackColor = Color.FromArgb(11, 12, 16);
            ForeColor = Color.FromArgb(241, 245, 249);
            Font = new Font("Segoe UI", 9.5f, FontStyle.Regular);
            DoubleBuffered = true;

            try { Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location); } catch { }
            _logoImage = DrawUtil.LoadEmbeddedImage("icon_apex.png");

            _btnMin = new Button
            {
                Text = "—",
                Location = new Point(480, 14),
                Size = new Size(28, 28),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(17, 19, 28),
                ForeColor = Color.FromArgb(148, 163, 184),
                Font = new Font("Segoe UI", 9.0f, FontStyle.Bold),
                Cursor = Cursors.Hand,
                TabStop = false
            };
            _btnMin.FlatAppearance.BorderSize = 0;
            _btnMin.FlatAppearance.MouseOverBackColor = Color.FromArgb(32, 37, 54);
            _btnMin.Click += delegate { WindowState = FormWindowState.Minimized; };

            _btnClose = new Button
            {
                Text = "✕",
                Location = new Point(514, 14),
                Size = new Size(28, 28),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(17, 19, 28),
                ForeColor = Color.FromArgb(148, 163, 184),
                Font = new Font("Segoe UI", 9.0f, FontStyle.Bold),
                Cursor = Cursors.Hand,
                TabStop = false
            };
            _btnClose.FlatAppearance.BorderSize = 0;
            _btnClose.FlatAppearance.MouseOverBackColor = Color.FromArgb(190, 48, 68);
            _btnClose.Click += delegate
            {
                if (!_isInstalling) Close();
            };

            long baseBytes = 0, financeBytes = 0, growthBytes = 0, mediaWikiBytes = 0;
            try
            {
                using (Stream rs = Assembly.GetExecutingAssembly().GetManifestResourceStream("AEGIS_Payload.zip"))
                {
                    if (rs != null)
                    {
                        using (ZipArchive za = new ZipArchive(rs, ZipArchiveMode.Read))
                        {
                            foreach (ZipArchiveEntry ent in za.Entries)
                            {
                                string tag = InstallerCore.ClassifyOptionalModule(ent.FullName);
                                if (tag == "strata") _strataBytes += ent.Length;
                                else if (tag == "finance") financeBytes += ent.Length;
                                else if (tag == "growth") growthBytes += ent.Length;
                                else if (tag == "wiki" || tag == "entertainment") mediaWikiBytes += ent.Length;
                                else baseBytes += ent.Length;
                            }
                        }
                    }
                }
            }
            catch { }

            Label lblSection = new Label
            {
                Text = "Elige tus módulos",
                Location = new Point(26, 98),
                Size = new Size(165, 22),
                Font = new Font("Segoe UI", 9.8f, FontStyle.Bold),
                ForeColor = Color.FromArgb(203, 213, 225),
                BackColor = Color.Transparent
            };

            _diskHintLabel = new Label
            {
                Text = "Personalizá tu espacio · editable luego en Ajustes",
                Location = new Point(195, 99),
                Size = new Size(339, 20),
                Font = new Font("Segoe UI", 8.3f, FontStyle.Regular),
                ForeColor = Color.FromArgb(148, 163, 184),
                TextAlign = ContentAlignment.MiddleRight,
                BackColor = Color.Transparent
            };

            _cardFinance = new ModuleCardControl
            {
                Location = new Point(26, 126),
                Title = "Finanzas y Patrimonio",
                Description = "Cuentas, patrimonio, presupuesto, stock e inflación.",
                BadgeText = "Incluido",
                CardIcon = DrawUtil.LoadEmbeddedImage("icon_finance.png") ?? _logoImage,
                Checked = true,
                Locked = true
            };

            _cardGrowth = new ModuleCardControl
            {
                Location = new Point(26, 204),
                Title = "Desarrollo Personal",
                Description = "Objetivos, hábitos, agenda diaria y constructor de CV.",
                CardIcon = DrawUtil.LoadEmbeddedImage("icon_growth.png") ?? _logoImage,
                Checked = true
            };

            _cardMediaWiki = new ModuleCardControl
            {
                Location = new Point(26, 282),
                Title = "Entretenimiento y Códice",
                Description = "Catálogo visual, ruleta inteligente y wiki relacional.",
                CardIcon = DrawUtil.LoadEmbeddedImage("icon_entertainment.png") ?? _logoImage,
                Checked = true
            };

            _cardStrata = new ModuleCardControl
            {
                Location = new Point(26, 360),
                Title = "Strata Studio",
                Description = "Editor modular por capas .strata · opcional",
                CardIcon = DrawUtil.LoadEmbeddedImage("icon_strata.png") ?? _logoImage,
                Checked = true
            };

            EventHandler updateHint = delegate
            {
                int activeMods = 1
                    + (_cardGrowth.Checked ? 1 : 0)
                    + (_cardMediaWiki.Checked ? 1 : 0)
                    + (_cardStrata.Checked ? 1 : 0);
                _diskHintLabel.Text = activeMods == 4
                    ? "Personalizá tu espacio · editable luego en Ajustes"
                    : string.Format(
                        System.Globalization.CultureInfo.InvariantCulture,
                        "{0} de 4 módulos activos · editable luego en Ajustes",
                        activeMods
                    );
            };
            _cardGrowth.CheckedChanged += updateHint;
            _cardMediaWiki.CheckedChanged += updateHint;
            _cardStrata.CheckedChanged += updateHint;
            updateHint(this, EventArgs.Empty);

            _btnToggleAdvanced = new Label
            {
                Text = "Personalizar ubicación y accesos ▾",
                Location = new Point(26, 440),
                Size = new Size(320, 24),
                Font = new Font("Segoe UI", 9.0f, FontStyle.Regular),
                ForeColor = Color.FromArgb(167, 139, 250),
                BackColor = Color.Transparent,
                Cursor = Cursors.Hand
            };
            _btnToggleAdvanced.Click += delegate
            {
                if (_isInstalling) return;
                _advancedExpanded = !_advancedExpanded;
                _btnToggleAdvanced.Text = _advancedExpanded
                    ? "Personalizar ubicación y accesos ▴"
                    : "Personalizar ubicación y accesos ▾";
                UpdateLayout();
            };

            _advancedPanel = new Panel
            {
                Location = new Point(26, 470),
                Size = new Size(508, 136),
                BackColor = Color.FromArgb(17, 20, 29),
                Visible = false
            };

            Label dirLbl = new Label
            {
                Text = "Carpeta de destino",
                Location = new Point(12, 10),
                Size = new Size(220, 18),
                Font = new Font("Segoe UI", 8.6f, FontStyle.Bold),
                ForeColor = Color.FromArgb(180, 192, 212)
            };

            _dirBox = new TextBox
            {
                Text = InstallerCore.DefaultInstallDir(),
                Location = new Point(12, 31),
                Size = new Size(388, 25),
                BackColor = Color.FromArgb(11, 13, 19),
                ForeColor = Color.FromArgb(241, 245, 249),
                BorderStyle = BorderStyle.FixedSingle,
                Font = new Font("Segoe UI", 8.8f)
            };

            _btnBrowse = new Button
            {
                Text = "Examinar...",
                Location = new Point(408, 30),
                Size = new Size(88, 26),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(26, 31, 46),
                ForeColor = Color.FromArgb(226, 232, 240),
                Font = new Font("Segoe UI", 8.5f),
                Cursor = Cursors.Hand
            };
            _btnBrowse.FlatAppearance.BorderColor = Color.FromArgb(52, 60, 86);
            _btnBrowse.Click += delegate
            {
                using (FolderBrowserDialog fbd = new FolderBrowserDialog())
                {
                    fbd.Description = "Selecciona la carpeta donde instalar Apex";
                    fbd.SelectedPath = _dirBox.Text;
                    if (fbd.ShowDialog(this) == DialogResult.OK && !string.IsNullOrWhiteSpace(fbd.SelectedPath))
                    {
                        string p = fbd.SelectedPath.TrimEnd('\\');
                        if (!p.EndsWith("Apex", StringComparison.OrdinalIgnoreCase))
                        {
                            p = Path.Combine(p, "Apex");
                        }
                        _dirBox.Text = p;
                    }
                }
            };

            _chkDesktop = new CheckBox
            {
                Text = "Crear acceso directo en el Escritorio",
                Checked = true,
                Location = new Point(12, 64),
                Size = new Size(460, 21),
                ForeColor = Color.FromArgb(226, 232, 240),
                Font = new Font("Segoe UI", 8.8f)
            };

            _chkStartMenu = new CheckBox
            {
                Text = "Crear acceso directo en el Menú Inicio + Desinstalador",
                Checked = true,
                Location = new Point(12, 87),
                Size = new Size(460, 21),
                ForeColor = Color.FromArgb(226, 232, 240),
                Font = new Font("Segoe UI", 8.8f)
            };

            _chkLaunch = new CheckBox
            {
                Text = "Iniciar Apex al completar la instalación",
                Checked = true,
                Location = new Point(12, 110),
                Size = new Size(460, 21),
                ForeColor = Color.FromArgb(226, 232, 240),
                Font = new Font("Segoe UI", 8.8f)
            };

            _advancedPanel.Controls.AddRange(new Control[]
            {
                dirLbl, _dirBox, _btnBrowse, _chkDesktop, _chkStartMenu, _chkLaunch
            });

            _progress = new CapsuleProgressBar
            {
                Location = new Point(26, 476),
                Size = new Size(508, 10),
                Visible = false
            };

            _statusLabel = new Label
            {
                Text = "Preparando instalación...",
                Location = new Point(26, 492),
                Size = new Size(508, 20),
                Font = new Font("Segoe UI", 8.5f),
                ForeColor = Color.FromArgb(148, 163, 184),
                BackColor = Color.Transparent,
                Visible = false
            };

            _btnCancel = new ModernActionButton(false, "Cancelar")
            {
                Size = new Size(96, 38)
            };
            _btnCancel.Click += delegate
            {
                if (!_isInstalling) Close();
            };

            _btnInstall = new ModernActionButton(true, "Instalar Apex")
            {
                Size = new Size(134, 38)
            };
            _btnInstall.Click += OnInstallClick;

            Controls.AddRange(new Control[]
            {
                _btnMin, _btnClose,
                lblSection, _diskHintLabel,
                _cardFinance, _cardGrowth, _cardMediaWiki, _cardStrata,
                _btnToggleAdvanced, _advancedPanel,
                _progress, _statusLabel,
                _btnCancel, _btnInstall
            });

            UpdateLayout();
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            try
            {
                int cornerPref = 2;
                NativeMethods.DwmSetWindowAttribute(Handle, 33, ref cornerPref, 4);
                int darkMode = 1;
                NativeMethods.DwmSetWindowAttribute(Handle, 20, ref darkMode, 4);
            }
            catch { }
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button == MouseButtons.Left && e.Y <= 92)
            {
                NativeMethods.ReleaseCapture();
                NativeMethods.SendMessage(Handle, NativeMethods.WM_NCLBUTTONDOWN, new IntPtr(NativeMethods.HTCAPTION), IntPtr.Zero);
            }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;

            Rectangle glowBounds = new Rectangle(-90, -140, 520, 300);
            using (GraphicsPath glowPath = new GraphicsPath())
            {
                glowPath.AddEllipse(glowBounds);
                using (PathGradientBrush pgb = new PathGradientBrush(glowPath))
                {
                    pgb.CenterColor = Color.FromArgb(46, 124, 92, 255);
                    pgb.SurroundColors = new Color[] { Color.FromArgb(0, 11, 12, 16) };
                    g.FillEllipse(pgb, glowBounds);
                }
            }

            if (_logoImage != null)
            {
                g.DrawImage(_logoImage, new Rectangle(26, 22, 38, 38));
            }

            using (Font brandFont = new Font("Segoe UI", 18.5f, FontStyle.Bold))
            using (SolidBrush brandBr = new SolidBrush(Color.FromArgb(248, 250, 252)))
            {
                g.DrawString("APEX", brandFont, brandBr, new PointF(74, 17));
            }

            using (Font subFont = new Font("Segoe UI", 9.3f, FontStyle.Regular))
            using (SolidBrush subBr = new SolidBrush(Color.FromArgb(148, 163, 184)))
            {
                g.DrawString(
                    "Tu espacio personal de finanzas, hábitos y estudio.",
                    subFont,
                    subBr,
                    new RectangleF(75, 49, 396, 22)
                );
            }

            using (Pen sepPen = new Pen(Color.FromArgb(28, 32, 46), 1.0f))
            {
                g.DrawLine(sepPen, 26, 86, ClientSize.Width - 26, 86);
            }

            using (Pen framePen = new Pen(Color.FromArgb(30, 35, 50), 1.0f))
            {
                g.DrawRectangle(framePen, 0, 0, ClientSize.Width - 1, ClientSize.Height - 1);
            }
        }

        private void UpdateLayout()
        {
            _advancedPanel.Visible = _advancedExpanded;
            int yCursor = _advancedExpanded ? 620 : 476;

            _progress.Visible = _isInstalling;
            _statusLabel.Visible = _isInstalling;
            if (_isInstalling)
            {
                _progress.Location = new Point(26, yCursor);
                _statusLabel.Location = new Point(26, yCursor + 15);
                yCursor += 46;
            }

            _btnCancel.Location = new Point(292, yCursor);
            _btnInstall.Location = new Point(400, yCursor);
            ClientSize = new Size(560, yCursor + 60);
            Invalidate();
        }

        private async void OnInstallClick(object sender, EventArgs e)
        {
            string targetDir = _dirBox.Text.Trim();
            if (string.IsNullOrWhiteSpace(targetDir))
            {
                MessageBox.Show(this, "Ingresa una carpeta de destino válida.", InstallerCore.AppName, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }

            _isInstalling = true;
            _btnInstall.Enabled = false;
            _btnCancel.Enabled = false;
            _btnBrowse.Enabled = false;
            _dirBox.Enabled = false;
            _cardGrowth.Enabled = false;
            _cardMediaWiki.Enabled = false;
            _cardStrata.Enabled = false;
            _progress.Value = 4;
            _statusLabel.Text = "Iniciando instalación de Apex...";
            UpdateLayout();

            IProgress<Tuple<int, string>> prog = new Progress<Tuple<int, string>>(p =>
            {
                _progress.Value = Math.Max(0, Math.Min(100, p.Item1));
                _statusLabel.Text = p.Item2;
            });

            bool installFinance = true;
            bool installMediaWiki = _cardMediaWiki.Checked;
            bool installGrowth = _cardGrowth.Checked;
            bool installStrata = _cardStrata.Checked;
            bool desktop = _chkDesktop.Checked;
            bool startMenu = _chkStartMenu.Checked;
            bool launchAfter = _chkLaunch.Checked;

            try
            {
                await Task.Run(() => InstallerCore.InstallPayload(
                    targetDir,
                    desktop,
                    startMenu,
                    prog,
                    true,
                    installStrata,
                    installMediaWiki,
                    installFinance,
                    installGrowth,
                    installMediaWiki,
                    true
                ));
                string exePath = Path.Combine(targetDir, InstallerCore.AppExe);
                if (launchAfter && File.Exists(exePath))
                {
                    Process.Start(new ProcessStartInfo
                    {
                        FileName = exePath,
                        WorkingDirectory = targetDir,
                        UseShellExecute = true
                    });
                }
                else
                {
                    MessageBox.Show(this, "Apex se instaló correctamente en:\n" + targetDir, InstallerCore.AppName, MessageBoxButtons.OK, MessageBoxIcon.Information);
                }
                Close();
            }
            catch (Exception ex)
            {
                _isInstalling = false;
                _btnInstall.Enabled = true;
                _btnCancel.Enabled = true;
                _btnBrowse.Enabled = true;
                _dirBox.Enabled = true;
                _cardGrowth.Enabled = true;
                _cardMediaWiki.Enabled = true;
                _cardStrata.Enabled = true;
                UpdateLayout();
                _statusLabel.Text = "Error: " + ex.Message;
                _statusLabel.Visible = true;
                MessageBox.Show(this, "No se pudo completar la instalación:\n" + ex.Message, InstallerCore.AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }
    }

    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            try { NativeMethods.SetCurrentProcessExplicitAppUserModelID("aegis.terminal.setup.1"); } catch { }

            bool silent = false;
            bool uninstall = false;
            bool noStart = false;
            bool noDesktop = false;
            bool noStartMenu = false;
            bool noRegistry = false;
            bool noStrata = false;
            bool noWiki = false;
            bool noFinance = false;
            bool noGrowth = false;
            bool noEntertainment = false;
            string customDir = string.Empty;

            if (args != null)
            {
                foreach (string raw in args)
                {
                    string a = (raw ?? string.Empty).Trim();
                    string upper = a.ToUpperInvariant();
                    if (upper == "/SILENT" || upper == "--SILENT") silent = true;
                    else if (upper == "/UNINSTALL" || upper == "--UNINSTALL") uninstall = true;
                    else if (upper == "/NOSTART" || upper == "--NOSTART") noStart = true;
                    else if (upper == "/NODESKTOP" || upper == "--NODESKTOP") noDesktop = true;
                    else if (upper == "/NOSTARTMENU" || upper == "--NOSTARTMENU") noStartMenu = true;
                    else if (upper == "/NOREGISTRY" || upper == "--NOREGISTRY") noRegistry = true;
                    else if (upper == "/NOSTRATA" || upper == "--NOSTRATA" || upper == "--NO-STRATA") noStrata = true;
                    else if (upper == "/NOWIKI" || upper == "--NOWIKI" || upper == "--NO-WIKI") noWiki = true;
                    else if (upper == "/NOFINANCE" || upper == "--NOFINANCE" || upper == "--NO-FINANCE") noFinance = true;
                    else if (upper == "/NOGROWTH" || upper == "--NOGROWTH" || upper == "--NO-GROWTH") noGrowth = true;
                    else if (upper == "/NOENTERTAINMENT" || upper == "--NOENTERTAINMENT" || upper == "--NO-ENTERTAINMENT") noEntertainment = true;
                    else if (upper == "/NOMEDIAWIKI" || upper == "--NOMEDIAWIKI" || upper == "--NO-MEDIA-WIKI") { noWiki = true; noEntertainment = true; }
                    else if (upper.StartsWith("/DIR=")) customDir = a.Substring(5).Trim('"');
                    else if (upper.StartsWith("--DIR=")) customDir = a.Substring(6).Trim('"');
                }
            }

            bool hasEmbeddedPayload = Assembly.GetExecutingAssembly().GetManifestResourceStream("AEGIS_Payload.zip") != null;
            if (!hasEmbeddedPayload && !uninstall)
            {
                uninstall = true;
            }

            if (uninstall)
            {
                if (!silent)
                {
                    DialogResult dr = MessageBox.Show(
                        "¿Deseas desinstalar Apex de esta computadora?\n\nTus datos personales (%APPDATA%\\Apex) y tu carpeta espejo externa (Documentos\\Apex_Respaldos) NO se borrarán y se conservarán intactos.",
                        InstallerCore.AppName,
                        MessageBoxButtons.YesNo,
                        MessageBoxIcon.Question
                    );
                    if (dr != DialogResult.Yes) return 0;
                }
                InstallerCore.Uninstall(customDir);
                return 0;
            }

            if (silent)
            {
                string target = string.IsNullOrWhiteSpace(customDir) ? InstallerCore.DefaultInstallDir() : customDir;
                bool stripAny = noStrata || noWiki || noFinance || noGrowth || noEntertainment;
                InstallerCore.InstallPayload(target, !noDesktop, !noStartMenu, null, !noRegistry, !noStrata, !noWiki, !noFinance, !noGrowth, !noEntertainment, stripAny);
                if (!noStart)
                {
                    string exePath = Path.Combine(target, InstallerCore.AppExe);
                    if (File.Exists(exePath))
                    {
                        Process.Start(new ProcessStartInfo { FileName = exePath, WorkingDirectory = target, UseShellExecute = true });
                    }
                }
                return 0;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new InstallerForm());
            return 0;
        }
    }
}
"""


def find_csc_exe() -> Path:
    """Localiza el compilador C# nativo incluido en Windows (.NET Framework 4.x)."""
    windir = Path(os.environ.get("WINDIR", r"C:\Windows"))
    for candidate in (
        windir / "Microsoft.NET" / "Framework64" / "v4.0.30319" / "csc.exe",
        windir / "Microsoft.NET" / "Framework" / "v4.0.30319" / "csc.exe",
    ):
        if candidate.exists():
            return candidate
    raise FileNotFoundError("No se encontró el compilador nativo csc.exe de Windows.")


def generate_icon(ico_path: Path) -> Path:
    """Genera el archivo aegis_terminal.ico oficial usando QGuiApplication si hace falta."""
    app = QGuiApplication.instance()
    created = False
    if app is None:
        app = QGuiApplication([])
        created = True
    try:
        ico_path.parent.mkdir(parents=True, exist_ok=True)
        ico_path.write_bytes(build_ico_bytes())
        return ico_path
    finally:
        if created:
            app.quit()


def build_pyinstaller_bundle(dist_dir: Path, work_dir: Path, ico_path: Path) -> Path:
    """Empaqueta AEGIS_Terminal (Python + PySide6 + QtWebEngine + ui + data_defaults) sin dependencias externas."""
    bundle_dir = dist_dir / "AEGIS_Terminal"
    if bundle_dir.exists():
        shutil.rmtree(bundle_dir)

    cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--windowed",
        "--onedir",
        "--name",
        "AEGIS_Terminal",
        "--icon",
        str(ico_path),
        "--distpath",
        str(dist_dir),
        "--workpath",
        str(work_dir / "pyinstaller_build"),
        "--specpath",
        str(work_dir),
        "--add-data",
        f"{_ROOT / 'ui'};ui",
        "--add-data",
        f"{_ROOT / 'data_defaults'};data_defaults",
        "--add-data",
        f"{_ROOT / 'apps' / 'strata' / 'ui'};apps/strata/ui",
        "--add-data",
        f"{_ROOT / 'apps' / 'strata' / 'qtwebengine_dictionaries'};apps/strata/qtwebengine_dictionaries",
        "--add-data",
        f"{_ROOT / 'apps' / 'strata' / 'core' / 'license_public.json'};apps/strata/core",
        "--add-data",
        f"{_ROOT / 'core' / 'conexion_nube.json'};core",
        "--add-data",
        f"{_ROOT / 'apps' / 'strata' / 'app_icon.ico'};apps/strata",
        "--collect-submodules",
        "apps.strata",
        "--hidden-import",
        "core",
        "--hidden-import",
        "core.bridge",
        "--hidden-import",
        "core.calendar_math",
        "--hidden-import",
        "core.cloud_auth",
        "--hidden-import",
        "core.display_prefs",
        "--hidden-import",
        "core.features",
        "--hidden-import",
        "core.icon_gen",
        "--hidden-import",
        "core.licensing",
        "--hidden-import",
        "core.logger",
        "--hidden-import",
        "core.paths",
        "--hidden-import",
        "core.quick_capture",
        "--hidden-import",
        "core.schemas",
        "--hidden-import",
        "core.security",
        "--hidden-import",
        "core.storage",
        "--hidden-import",
        "core.cv_export",
        "--hidden-import",
        "core.win_integration",
        "--hidden-import",
        "core.importers",
        "--hidden-import",
        "core.importers.bank_importers",
        "--hidden-import",
        "core.importers.media_importers",
        "--hidden-import",
        "core.strata_icon",
        "--hidden-import",
        "core.xlsx_export",
        "--hidden-import",
        "openpyxl",
        "--collect-submodules",
        "openpyxl",
        "--hidden-import",
        "jsonschema",
        "--hidden-import",
        "cryptography",
        "--hidden-import",
        "cryptography.fernet",
        "--hidden-import",
        "cryptography.hazmat.primitives.asymmetric.ed25519",
        "--hidden-import",
        "cryptography.hazmat.primitives.ciphers.aead",
        "--hidden-import",
        "cryptography.hazmat.primitives.kdf.pbkdf2",
        "--hidden-import",
        "cryptography.hazmat.primitives.hashes",
        "--hidden-import",
        "PySide6.QtWebEngineWidgets",
        "--hidden-import",
        "PySide6.QtWebEngineCore",
        "--hidden-import",
        "PySide6.QtWebChannel",
        "--hidden-import",
        "PySide6.QtNetwork",
        "--hidden-import",
        "PySide6.QtSvg",
        "--hidden-import",
        "PySide6.QtTextToSpeech",
        "--exclude-module",
        "pytest",
        "--exclude-module",
        "tkinter",
        str(_ROOT / "main.py"),
    ]
    res = subprocess.run(cmd, cwd=str(_ROOT), stdin=subprocess.DEVNULL, check=False)
    if res.returncode != 0 or not (bundle_dir / APP_EXE_NAME).exists():
        raise RuntimeError(f"PyInstaller falló con código {res.returncode}.")

    # Copia los iconos oficiales junto al ejecutable para accesos directos, .strata e instalador
    shutil.copy2(ico_path, bundle_dir / "aegis_terminal.ico")
    ensure_strata_doc_icon(bundle_dir / "strata_doc.ico", force=True)
    return bundle_dir


def create_payload_zip(bundle_dir: Path, zip_path: Path) -> Path:
    """Comprime la carpeta dist/AEGIS_Terminal en un ZIP reproducible para incrustar en Setup.exe."""
    ico_in_bundle = bundle_dir / "aegis_terminal.ico"
    uninstall_target = bundle_dir / "Uninstall_Apex.exe"
    if ico_in_bundle.is_file():
        try:
            compile_windows_setup_exe(None, ico_in_bundle, uninstall_target)
        except Exception:
            pass
    if zip_path.exists():
        zip_path.unlink()
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for item in sorted(bundle_dir.rglob("*")):
            if item.is_file():
                rel = item.relative_to(bundle_dir).as_posix()
                zf.write(item, arcname=rel)
    return zip_path


def prepare_installer_icons(work_dir: Path) -> dict[str, Path]:
    """Genera/recopila los 5 PNG transparentes oficiales para incrustar en el instalador C#."""
    work_dir.mkdir(parents=True, exist_ok=True)
    app = QGuiApplication.instance()
    created = False
    if app is None:
        app = QGuiApplication([])
        created = True
    try:
        apex_png = work_dir / "icon_apex.png"
        apex_png.write_bytes(_qimage_to_png_bytes(_render_icon_frame(64)))
        emblems_dir = _ROOT / "ui" / "assets" / "planets" / "emblems"
        res_map: dict[str, Path] = {"icon_apex.png": apex_png}
        for key in ("finance", "growth", "entertainment", "strata"):
            cand = emblems_dir / f"{key}.png"
            dst = work_dir / f"icon_{key}.png"
            if cand.is_file():
                shutil.copy2(cand, dst)
            else:
                shutil.copy2(apex_png, dst)
            res_map[f"icon_{key}.png"] = dst
        return res_map
    finally:
        if created:
            app.quit()


def compile_windows_setup_exe(
    payload_zip: Path | None,
    ico_path: Path,
    output_exe: Path,
    icon_resources: dict[str, Path] | None = None,
) -> Path:
    """Compila el instalador auto-extraíble GUI/Silent AEGIS_Setup.exe (o desinstalador ligero si payload_zip es None)."""
    csc = find_csc_exe()
    output_exe.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="aegis_setup_build_") as tmp:
        tmp_dir = Path(tmp)
        cs_path = tmp_dir / "AegisSetup.cs"
        cs_path.write_text(INSTALLER_CSHARP_SOURCE.strip(), encoding="utf-8")
        res_icons = icon_resources if icon_resources is not None else prepare_installer_icons(tmp_dir / "icons")

        cmd = [
            str(csc),
            "/nologo",
            "/target:winexe",
            "/optimize+",
            "/platform:anycpu",
            f"/out:{output_exe}",
            f"/win32icon:{ico_path}",
        ]
        if payload_zip is not None:
            cmd.append(f"/resource:{payload_zip},AEGIS_Payload.zip")
        for res_name, res_path in sorted(res_icons.items()):
            if Path(res_path).is_file():
                cmd.append(f"/resource:{res_path},{res_name}")
        cmd.extend([
            "/reference:System.dll",
            "/reference:System.Core.dll",
            "/reference:System.Drawing.dll",
            "/reference:System.Windows.Forms.dll",
            "/reference:System.IO.Compression.dll",
            "/reference:System.IO.Compression.FileSystem.dll",
            str(cs_path),
        ])
        res = subprocess.run(cmd, stdin=subprocess.DEVNULL, capture_output=True, text=True, check=False)
        if res.returncode != 0 or not output_exe.exists():
            raise RuntimeError(
                f"Falló la compilación de AEGIS_Setup.exe ({res.returncode}):\n{res.stdout}\n{res.stderr}"
            )
    return output_exe


def build_all(output_dir: Path, keep_bundle: bool = True) -> tuple[Path, Path]:
    """Construye la aplicación standalone y el instalador AEGIS_Setup.exe."""
    output_dir = output_dir.resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="aegis_pkg_") as work_tmp:
        work_dir = Path(work_tmp)
        ico_path = generate_icon(work_dir / "aegis_terminal.ico")
        icon_resources = prepare_installer_icons(work_dir / "installer_icons")
        print("[1/3] Empaquetando Apex con PyInstaller...")
        bundle_dir = build_pyinstaller_bundle(output_dir, work_dir, ico_path)
        print(f"      Bundle listo en: {bundle_dir}")

        print("[2/3] Comprimiendo payload standalone...")
        zip_path = create_payload_zip(bundle_dir, work_dir / "AEGIS_Payload.zip")
        zip_mb = zip_path.stat().st_size / (1024 * 1024)
        print(f"      Payload ZIP: {zip_mb:.1f} MB")

        print("[3/3] Compilando instalador nativo AEGIS_Setup.exe...")
        setup_exe = compile_windows_setup_exe(
            zip_path,
            ico_path,
            output_dir / "AEGIS_Setup.exe",
            icon_resources=icon_resources,
        )
        setup_mb = setup_exe.stat().st_size / (1024 * 1024)
        print(f"      Instalador listo en: {setup_exe} ({setup_mb:.1f} MB)")

        if not keep_bundle and bundle_dir.exists():
            shutil.rmtree(bundle_dir, ignore_errors=True)
        return bundle_dir, setup_exe


def main() -> None:
    parser = argparse.ArgumentParser(description="Genera dist/AEGIS_Setup.exe para instalar AEGIS en otra PC.")
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=_ROOT / "dist",
        help="Directorio de salida (default: ./dist)",
    )
    parser.add_argument(
        "--setup-only",
        action="store_true",
        help="Elimina la carpeta intermedia dist/AEGIS_Terminal dejando solo AEGIS_Setup.exe.",
    )
    args = parser.parse_args()
    build_all(args.output_dir, keep_bundle=not args.setup_only)


if __name__ == "__main__":
    main()
