@echo off
rem Run Exvius Save Forge straight from source (no build needed). Needs Python 3.10+.
cd /d "%~dp0"
where py >nul 2>nul && (py -3 -m exvius_editor %*) || (python -m exvius_editor %*)
