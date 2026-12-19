; Instalador do Studio de Projeção NT (Inno Setup 6). Montado pelo GitHub Actions:
;   ISCC.exe /DVersao=2.0.5 instalador.iss   →   dist\StudioProjecaoNT-Instalar.exe
; Instala na pasta do usuário (sem precisar de administrador), então as atualizações
; automáticas conseguem trocar o app. Os DADOS ficam em Documentos\StudioProjecaoNT (ou na pasta antiga).

#ifndef Versao
  #define Versao "0.0.0"
#endif

[Setup]
AppId={{7C1E3B5A-4D2F-4B8E-9A61-5F0C2D8E1A47}
AppName=Studio de Projeção NT
AppVersion={#Versao}
AppVerName=Studio de Projeção NT {#Versao}
AppPublisher=Multimídia Novo Tempo Igarassu
DefaultDirName={localappdata}\Programs\StudioProjecaoNT
DefaultGroupName=Studio de Projeção NT
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
OutputDir=dist
OutputBaseFilename=StudioProjecaoNT-Instalar
SetupIconFile=assets\icons\app.ico
UninstallDisplayIcon={app}\StudioProjecaoNT.exe
UninstallDisplayName=Studio de Projeção NT
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "pt"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Tasks]
Name: "atalho"; Description: "Criar atalho na Área de trabalho"
Name: "iniciar"; Description: "Ligar junto com o Windows (fica perto do relógio)"

[Files]
Source: "dist\StudioProjecaoNT.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\Studio de Projeção NT"; Filename: "{app}\StudioProjecaoNT.exe"
Name: "{group}\Desinstalar o Studio de Projeção NT"; Filename: "{uninstallexe}"
Name: "{userdesktop}\Studio de Projeção NT"; Filename: "{app}\StudioProjecaoNT.exe"; Tasks: atalho
Name: "{userstartup}\Studio de Projeção NT"; Filename: "{app}\StudioProjecaoNT.exe"; Parameters: "--sem-navegador"; Tasks: iniciar

[Run]
Filename: "{app}\StudioProjecaoNT.exe"; Description: "Abrir o Studio de Projeção NT agora"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{app}\StudioProjecaoNT.exe"; Parameters: "--desligar"; Flags: runhidden waituntilterminated; RunOnceId: "desligar"

[UninstallDelete]
; Só o app e as sobras das atualizações. Os DADOS (visitantes, slides, vídeos) não são apagados.
Type: files; Name: "{app}\StudioProjecaoNT.exe.antigo*"
Type: files; Name: "{app}\StudioProjecaoNT.exe.novo"
