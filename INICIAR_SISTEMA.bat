@echo off
rem =============================================================
rem  PROJECAO DE VISITANTES - liga o sistema SEM a janela preta
rem  e abre a TELA DE OPERACAO no navegador escolhido nos Ajustes
rem  (na primeira vez, no navegador padrao do Windows).
rem
rem  - Verifica o Python e se os arquivos foram extraidos do .zip
rem  - O servidor confere o restante (porta, camada de projecao)
rem  - Se o sistema ja estiver ligado, so abre a tela de novo
rem  - Se nada abrir, use o DIAGNOSTICO.bat
rem =============================================================
cd /d "%~dp0"
if not exist "%~dp0servidor.py" goto nao_extraido
echo %~dp0 | find /i ".zip" >nul && goto nao_extraido
where pyw >nul 2>nul && goto com_pyw
where pythonw >nul 2>nul && goto com_pythonw
goto sem_python

:com_pyw
start "" pyw -3 servidor.py --operacao
exit /b

:com_pythonw
start "" pythonw servidor.py --operacao
exit /b

:sem_python
start "" powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0ferramentas\aviso-inicio.ps1" -Tipo semPython
exit /b

:nao_extraido
start "" powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0ferramentas\aviso-inicio.ps1" -Tipo naoExtraido
exit /b
