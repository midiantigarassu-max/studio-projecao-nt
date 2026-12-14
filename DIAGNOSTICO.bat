@echo off
chcp 65001 >nul
title Boas-Vindas - DIAGNOSTICO (deixe esta janela aberta)
cd /d "%~dp0"
echo.
echo  ===== DIAGNOSTICO DO SISTEMA BOAS-VINDAS =====
echo  Pasta: %~dp0
echo.
if not exist "%~dp0servidor.py" (
  echo  [ERRO] servidor.py nao encontrado: os arquivos nao foram extraidos do .zip.
  echo         Clique com o botao direito no zip, "Extrair tudo...", e use a pasta extraida.
  goto fim
)
echo %~dp0 | find /i ".zip" >nul && (
  echo  [ERRO] Voce esta abrindo de DENTRO do .zip. Extraia primeiro: botao direito no zip, "Extrair tudo...".
  goto fim
)
echo  Procurando o Python...
where py 2>nul
where python 2>nul
where pythonw 2>nul
echo.
where py >nul 2>nul && goto com_py
where python >nul 2>nul && goto com_python
echo  [ERRO] Python nao encontrado. Instale em https://www.python.org/downloads/
echo         marcando "Add Python to PATH", e abra este arquivo de novo.
goto fim

:com_py
py -3 --version
echo.
echo  Ligando o sistema COM esta janela (os erros aparecem aqui)...
echo  Para desligar: feche esta janela.
echo.
py -3 servidor.py --diagnostico
goto fim

:com_python
python --version
echo.
echo  Ligando o sistema COM esta janela (os erros aparecem aqui)...
echo  Para desligar: feche esta janela.
echo.
python servidor.py --diagnostico

:fim
echo.
echo  Se apareceu algum erro acima, tire uma foto desta janela e mande para quem esta ajudando.
pause
