@echo off
setlocal

REM Quick entry: build only
cd /d "%~dp0"
cmd /c ".\start-runtime.bat build"
exit /b %errorlevel%

