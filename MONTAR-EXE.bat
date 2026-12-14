@echo off
rem Monta o StudioProjecaoNT.exe NESTE computador (alternativa ao GitHub Actions).
rem Precisa do Python 3.10+ instalado. O .exe sai em dist\StudioProjecaoNT.exe
cd /d "%~dp0"
py -3 -m pip install -r requirements-build.txt || goto erro
py -3 -m PyInstaller StudioProjecaoNT.spec --noconfirm --clean || goto erro
echo.
echo Pronto: dist\StudioProjecaoNT.exe
pause
exit /b 0
:erro
echo.
echo Nao foi possivel montar. Veja as mensagens acima.
pause
exit /b 1
