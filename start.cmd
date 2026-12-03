@echo off
setlocal
cd /d "%~dp0"
set "BUNDLED_NODE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
if exist "%BUNDLED_NODE%" (
 set "NODE_EXE=%BUNDLED_NODE%"
) else (
 where node >nul 2>nul
 if errorlevel 1 (
  echo Install Node.js 24 LTS from https://nodejs.org/ then restart this file.
  pause
  exit /b 1
 )
 set "NODE_EXE=node"
)
"%NODE_EXE%" --disable-warning=ExperimentalWarning "%~dp0server.mjs"
if errorlevel 1 pause
