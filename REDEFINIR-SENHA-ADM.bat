@echo off
chcp 65001 >nul
title Redefinir senha de administrador
cd /d "%~dp0"
echo.
echo  Isto apaga a senha de administrador (os nomes e as listas NAO sao apagados).
echo  Depois, abra o AJUSTES-ADMINISTRADOR.bat para criar outra senha.
echo.
set /p ok= Digite S e Enter para continuar: 
if /i not "%ok%"=="S" goto fim
where py >nul 2>nul && (py -3 servidor.py --redefinir-adm) || (python servidor.py --redefinir-adm)
:fim
pause
