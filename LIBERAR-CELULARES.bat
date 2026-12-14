@echo off
rem =============================================================
rem  Libera no Firewall do Windows a porta do sistema, para os
rem  celulares conseguirem abrir o link (inclusive em Wi-Fi que o
rem  Windows marcou como "rede publica"). Pede permissao de administrador.
rem =============================================================
cd /d "%~dp0"
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
set PORTA=8080
for /f "tokens=2 delims==" %%a in ('findstr /r /b /c:"porta *=" config.ini') do set PORTA=%%a
set PORTA=%PORTA: =%
title Boas-Vindas - liberar celulares
netsh advfirewall firewall delete rule name="Boas-Vindas (celulares)" >nul 2>&1
netsh advfirewall firewall add rule name="Boas-Vindas (celulares)" dir=in action=allow protocol=TCP localport=%PORTA% profile=any
echo.
echo  Pronto: a porta %PORTA% foi liberada para os celulares.
echo  Abra o INICIAR.bat e tente o link no celular de novo.
echo.
pause
