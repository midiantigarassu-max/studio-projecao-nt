@echo off
rem =============================================================
rem  PROJECAO DE VISITANTES - desliga tudo: servidor local,
rem  tela de projecao (camada) e celulares da recepcao.
rem  Os dados continuam salvos. Tambem da para desligar pela
rem  tela de operacao (Ajustes > Desligar sistema).
rem =============================================================
cd /d "%~dp0"
where pyw >nul 2>nul && (start "" pyw -3 servidor.py --desligar) && exit /b
where pythonw >nul 2>nul && (start "" pythonw servidor.py --desligar) && exit /b
start "" powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0ferramentas\aviso-inicio.ps1" -Tipo semPython
exit /b
