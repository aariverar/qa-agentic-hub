; Instalador de TSOFT QA Agentic Hub (Inno Setup 6). Lo compila installer/build.mjs con:
;   ISCC /DAppVersion=1.0.0 /DStageDir=... /DOutputDir=... installer\hub.iss
#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef StageDir
  #error StageDir es obligatorio
#endif
#ifndef InstallerDir
  #error InstallerDir es obligatorio
#endif
#ifndef OutputDir
  #define OutputDir "..\build\out"
#endif

[Setup]
AppId={{8F6C2B7A-3D41-4E8B-9A57-6C1D0E5B7F42}
AppName=TSOFT QA Agentic Hub
AppVersion={#AppVersion}
AppPublisher=TSOFT
DefaultDirName={localappdata}\Programs\TSOFT QA Agentic Hub
DefaultGroupName=TSOFT QA Agentic Hub
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir={#OutputDir}
OutputBaseFilename=TSOFT-QA-Agentic-Hub-Setup-{#AppVersion}
Compression=lzma2/fast
SolidCompression=yes
LZMAUseSeparateProcess=yes
WizardStyle=modern
SetupIconFile={#InstallerDir}\assets\icon.ico
WizardImageFile={#InstallerDir}\assets\wizard-large.bmp
WizardSmallImageFile={#InstallerDir}\assets\wizard-small.bmp
UninstallDisplayIcon={app}\icon.ico
InfoAfterFile={#StageDir}\LEEME.txt
UninstallDisplayName=TSOFT QA Agentic Hub
CloseApplications=no

[Languages]
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"

[Tasks]
Name: "desktopicon"; Description: "Crear un acceso directo en el escritorio"; GroupDescription: "Accesos directos:"

[Files]
Source: "{#InstallerDir}\assets\icon.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#StageDir}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion
; La configuración vive junto a los datos y nunca se pisa ni se borra: es de la persona.
Source: "{#InstallerDir}\config.env.template"; DestDir: "{localappdata}\Oficina3D"; DestName: "config.env"; Flags: onlyifdoesntexist uninsneveruninstall

[Icons]
Name: "{autoprograms}\TSOFT QA Agentic Hub"; Filename: "{app}\iniciar-hub.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\icon.ico"; Flags: runminimized
Name: "{autoprograms}\Configuración TSOFT QA Agentic Hub"; Filename: "notepad.exe"; Parameters: """{localappdata}\Oficina3D\config.env"""
Name: "{autoprograms}\Carpeta de datos de TSOFT QA Agentic Hub"; Filename: "{localappdata}\Oficina3D"
Name: "{autoprograms}\Leeme TSOFT QA Agentic Hub"; Filename: "{app}\LEEME.txt"
Name: "{autodesktop}\TSOFT QA Agentic Hub"; Filename: "{app}\iniciar-hub.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\icon.ico"; Flags: runminimized; Tasks: desktopicon

[Run]
Filename: "{app}\iniciar-hub.cmd"; Description: "Abrir TSOFT QA Agentic Hub ahora"; Flags: postinstall nowait skipifsilent shellexec runminimized

[Code]
// Cierra el hub si está en marcha (al actualizar o desinstalar), para poder reemplazar sus archivos.
procedure StopHub();
var
  Script: String;
  ResultCode: Integer;
begin
  Script := ExpandConstant('{app}\detener-hub.ps1');
  if FileExists(Script) then
    Exec('powershell.exe', '-NoProfile -ExecutionPolicy Bypass -File "' + Script + '"', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopHub();
  Result := '';
end;

function InitializeUninstall(): Boolean;
begin
  StopHub();
  Result := True;
end;
