@echo off
rem One-click Windows build for Exvius Save Forge.
rem Needs Python 3.10+ from python.org (tick "Add python.exe to PATH"), or the "py" launcher.
setlocal
cd /d "%~dp0\.."
where py >nul 2>nul && (set PY=py -3) || (set PY=python)
echo Creating build environment...
%PY% -m venv .venv-build || goto :err
call .venv-build\Scripts\activate.bat || goto :err
python -m pip install --upgrade pip pyinstaller==6.* || goto :err
echo Building ExviusSaveForge.exe ...
python -m PyInstaller --noconfirm --clean --onefile --noconsole --name ExviusSaveForge --icon "%CD%\packaging\ExviusSaveForge.ico" ^
  --paths "%CD%" ^
  --add-data "%CD%\exvius_editor\web;exvius_editor/web" ^
  --add-data "%CD%\exvius_editor\data;exvius_editor/data" ^
  --distpath release --workpath packaging\pyi-work --specpath packaging packaging\launcher.py || goto :err
echo.
echo Done: %CD%\release\ExviusSaveForge.exe
pause
exit /b 0
:err
echo Build failed.
pause
exit /b 1
