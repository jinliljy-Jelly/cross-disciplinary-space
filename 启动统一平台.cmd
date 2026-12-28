@echo off
setlocal
cd /d "%~dp0"
set "PORT=3001"
set "ASR_SCRIPT=%CD%\tools\asr_worker.py"
set "CONFIG=..\repo_cds\.env"
if exist ".env" set "CONFIG=.env"
if not exist "node_modules\tsx" call npm.cmd ci
if not exist "dist\index.html" call npm.cmd run build
if not exist "dist\index.html" goto failed
echo http://127.0.0.1:3001/
node --env-file-if-exists="%CONFIG%" --import tsx server/index.ts
:failed
pause
