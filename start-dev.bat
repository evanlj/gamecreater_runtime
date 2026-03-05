@echo off
setlocal

REM Quick entry: test watch mode
cd /d "%~dp0"
cmd /c ".\start-runtime.bat dev"
exit /b %errorlevel%

