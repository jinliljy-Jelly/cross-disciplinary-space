@echo off
setlocal
cd /d "%~dp0"
title Mars Show 5194 - keep this window open
set "NODE=node.exe"
if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
if not exist "dist\index.html" (
  echo Please run npm.cmd run build first.
  pause
  exit /b 1
)
set "MARS_PORT=5194"
echo Open http://127.0.0.1:5194/ in your browser. Keep this window open.
start "" /b "%NODE%" scripts\open-mars-when-ready.mjs
:serve
"%NODE%" scripts\keep-mars.mjs 2>>show-error.log
echo [%date% %time%] Exit %errorlevel%. Retrying in 3 seconds. >>show-error.log
echo Server stopped or already running. Retrying in 3 seconds.
timeout /t 3 /nobreak >nul
goto serve
