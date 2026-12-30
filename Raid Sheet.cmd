@echo off
title Raid Sheet
cd /d "%~dp0raidsheet"
set "NODE=node"
where node >nul 2>nul && goto run
if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe" & goto run
echo Raid Sheet needs Node.js, a free program from nodejs.org.
choice /m "Install it now"
if errorlevel 2 goto byhand
winget install --id OpenJS.NodeJS.LTS -e --source winget
if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe" & goto run
:byhand
echo.
echo Get Node.js from https://nodejs.org, install it, then open this again.
pause
exit /b 1
:run
echo Keep this window open while you play. Close it to stop Raid Sheet.
echo.
"%NODE%" server\main.mjs --open
if errorlevel 1 pause
