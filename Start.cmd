@echo off
setlocal
cd /d "%~dp0"
if exist "node_modules\electron\dist\electron.exe" goto local
if exist "%USERPROFILE%\GameLauncher\node_modules\electron\dist\electron.exe" goto existing
call npm.cmd ci
if errorlevel 1 goto failed
:local
start "" "node_modules\electron\dist\electron.exe" "%~dp0."
exit /b
:existing
start "" "%USERPROFILE%\GameLauncher\node_modules\electron\dist\electron.exe" "%~dp0."
exit /b
:failed
echo Could not prepare Electron. Check your Node.js installation and network connection.
pause
exit /b 1
