; Script de Inno Setup 6 para AEGIS // TERMINAL + Strata
; Actualiza de forma limpia sobre versiones previas sin tocar la carpeta data\ ni %APPDATA%\AEGIS

#define MyAppName "AEGIS // TERMINAL"
#define MyAppShortName "AEGIS Terminal"
#define MyAppVersion "1.8.0"
#define MyAppPublisher "AEGIS Systems"
#define MyAppExeName "AEGIS_Terminal.exe"
#define MyAppAssocName "Proyecto de AEGIS Strata"
#define MyAppAssocExt ".strata"
#define MyAppAssocKey "Strata.Project"

[Setup]
AppId={{A3E915F0-4E2A-4D7A-9C1B-AE6150000001}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={localappdata}\Programs\AEGIS_Terminal
DefaultGroupName={#MyAppShortName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=..\dist
OutputBaseFilename=AEGIS_Setup
SetupIconFile=..\dist\AEGIS_Terminal\aegis_terminal.ico
UninstallDisplayIcon={app}\AEGIS_Terminal.exe
Compression=lzma2/normal
SolidCompression=yes
WizardStyle=modern
ChangesAssociations=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=force
RestartApplications=yes

[Languages]
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Types]
Name: "full"; Description: "Instalación completa (AEGIS + Strata Studio)"
Name: "compact"; Description: "Solo AEGIS (Hub, Finanzas, Desarrollo Personal, Wiki)"
Name: "custom"; Description: "Instalación personalizada"; Flags: iscustom

[Components]
Name: "core"; Description: "Apex — Core [O-8] (Núcleo, Finanzas y Desarrollo Personal)"; Types: full compact custom; Flags: fixed
Name: "strata"; Description: "Strata Studio (Editor Literario y documentos .strata)"; Types: full custom
Name: "wiki"; Description: "Wiki / Códice (Base de conocimiento y grafo relacional)"; Types: full custom

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
; Copiar paquete PyInstaller --onedir excluyendo data\ y opcionalmente apps\strata
Source: "..\dist\AEGIS_Terminal\*"; DestDir: "{app}"; Excludes: "data\*,data,_internal\apps\strata\*,_internal\apps\strata,strata_doc.ico"; Components: core; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\dist\AEGIS_Terminal\_internal\apps\strata\*"; DestDir: "{app}\_internal\apps\strata"; Components: strata; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\dist\AEGIS_Terminal\strata_doc.ico"; DestDir: "{app}"; Components: strata; Flags: ignoreversion

[Dirs]
Name: "{app}\data"; Flags: uninsneveruninstall

[Icons]
Name: "{userprograms}\{#MyAppShortName}\{#MyAppShortName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; IconFilename: "{app}\aegis_terminal.ico"; Comment: "AEGIS // TERMINAL — Centro de Comando, Finanzas y Strata"
Name: "{userprograms}\{#MyAppShortName}\Desinstalar {#MyAppShortName}"; Filename: "{uninstallexe}"; IconFilename: "{app}\aegis_terminal.ico"
Name: "{userdesktop}\{#MyAppShortName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; IconFilename: "{app}\aegis_terminal.ico"; Tasks: desktopicon; Comment: "AEGIS // TERMINAL — Centro de Comando, Finanzas y Strata"

[Registry]
; Asociación automática de archivos .strata (solo si el componente Strata fue seleccionado)
Root: HKCU; Subkey: "Software\Classes\{#MyAppAssocExt}"; ValueType: string; ValueName: ""; ValueData: "{#MyAppAssocKey}"; Components: strata; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\{#MyAppAssocExt}"; ValueType: string; ValueName: "Content Type"; ValueData: "application/x-strata-project"; Components: strata
Root: HKCU; Subkey: "Software\Classes\{#MyAppAssocExt}\OpenWithProgids"; ValueType: string; ValueName: "{#MyAppAssocKey}"; ValueData: ""; Components: strata; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Classes\{#MyAppAssocKey}"; ValueType: string; ValueName: ""; ValueData: "{#MyAppAssocName}"; Components: strata; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\{#MyAppAssocKey}\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: """{app}\strata_doc.ico"",0"; Components: strata
Root: HKCU; Subkey: "Software\Classes\{#MyAppAssocKey}\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" ""%1"""; Components: strata
Root: HKCU; Subkey: "Software\Classes\Applications\{#MyAppExeName}\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" ""%1"""; Components: strata

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppShortName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent
