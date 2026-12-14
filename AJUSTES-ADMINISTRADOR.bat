@echo off
rem =============================================================
rem  Boas-Vindas - abre os AJUSTES DO ADMINISTRADOR no navegador
rem  (senhas, lista de cultos, titulo, prazo, planilha).
rem  Liga o sistema sozinho se ele estiver desligado.
rem  Se nada abrir, use o DIAGNOSTICO.bat.
rem =============================================================
cd /d "%~dp0"
if not exist "%~dp0servidor.py" goto nao_extraido
echo %~dp0 | find /i ".zip" >nul && goto nao_extraido
where pyw >nul 2>nul && goto com_pyw
where pythonw >nul 2>nul && goto com_pythonw
goto sem_python

:com_pyw
start "" pyw -3 servidor.py --ajustes
exit /b

:com_pythonw
start "" pythonw servidor.py --ajustes
exit /b

:sem_python
title Boas-Vindas
echo.
echo  O Python nao esta instalado neste computador.
echo  Vou abrir o site para baixar. Na instalacao, marque "Add Python to PATH".
echo  Depois de instalar, abra este arquivo de novo.
echo.
start "" https://www.python.org/downloads/
pause
exit /b

:nao_extraido
title Boas-Vindas
echo.
echo  ===============================================================
echo   ATENCAO: os arquivos ainda estao DENTRO do .zip.
echo.
echo   1. Feche esta janela.
echo   2. Clique com o botao direito no arquivo boas-vindas-local.zip
echo      e escolha "Extrair tudo...".
echo   3. Abra a pasta extraida e de dois cliques no INICIAR.bat.
echo  ===============================================================
echo.
pause
