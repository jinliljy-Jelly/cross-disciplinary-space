@echo off
cd /d "%~dp0"
set "VITE_PROXY_TARGET=http://127.0.0.1:3001"
curl.exe -fsS --max-time 4 http://127.0.0.1:3001/api/v1/devices >nul
if errorlevel 1 (
  echo Start the backend on port 3001 first.
  pause
  exit /b 1
)
call node_modules\.bin\vite.cmd preview --host 127.0.0.1 --port 5198 --strictPort --open
pause
