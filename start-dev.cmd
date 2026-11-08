@echo off
setlocal
cd /d "%~dp0backend"
if not exist ".venv\Scripts\python.exe" (
    echo Backend virtual environment is missing. See backend\README.md.
    pause
    exit /b 1
)
".venv\Scripts\python.exe" -m scripts.dev %*
if errorlevel 1 pause
endlocal
