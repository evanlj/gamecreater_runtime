@echo off
setlocal enabledelayedexpansion

REM ============================================================================
REM gamecreater_runtime startup script (Windows)
REM ----------------------------------------------------------------------------
REM Usage:
REM   start-runtime.bat                 -> default full (install + typecheck + build + test)
REM   start-runtime.bat full            -> same as above
REM   start-runtime.bat build           -> build only
REM   start-runtime.bat test            -> test only
REM   start-runtime.bat dev             -> test watch mode
REM ============================================================================

chcp 65001 >nul
cd /d "%~dp0"

set "MODE=%~1"
if "%MODE%"=="" set "MODE=full"

echo.
echo [INFO] gamecreater_runtime
echo [INFO] Workdir: %cd%
echo [INFO] Mode   : %MODE%
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found in PATH. Please install Node.js 18+.
  goto :fail
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] npm not found in PATH.
  goto :fail
)

if /I "%MODE%"=="full" goto :full
if /I "%MODE%"=="build" goto :build
if /I "%MODE%"=="test" goto :test
if /I "%MODE%"=="dev" goto :dev

echo [ERROR] Unsupported mode: %MODE%
echo [INFO] Supported: full ^| build ^| test ^| dev
goto :fail

:ensure_deps
if exist "node_modules" (
  echo [INFO] node_modules exists, skip npm install
) else (
  echo [INFO] Installing dependencies...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo [ERROR] npm install failed
    goto :fail
  )
)
goto :eof

:full
call :ensure_deps
echo [INFO] Running typecheck...
call npm run typecheck
if errorlevel 1 (
  echo [ERROR] typecheck failed
  goto :fail
)
echo [INFO] Running build...
call npm run build
if errorlevel 1 (
  echo [ERROR] build failed
  goto :fail
)
echo [INFO] Running tests...
call npm test
if errorlevel 1 (
  echo [ERROR] test failed
  goto :fail
)
goto :success

:build
call :ensure_deps
echo [INFO] Running build...
call npm run build
if errorlevel 1 (
  echo [ERROR] build failed
  goto :fail
)
goto :success

:test
call :ensure_deps
echo [INFO] Running tests...
call npm test
if errorlevel 1 (
  echo [ERROR] test failed
  goto :fail
)
goto :success

:dev
call :ensure_deps
echo [INFO] Starting test watch mode (Ctrl+C to exit)...
call npm run test:watch
if errorlevel 1 (
  echo [ERROR] test:watch exited with error
  goto :fail
)
goto :success

:success
echo.
echo [OK] Done: %MODE%
exit /b 0

:fail
echo.
echo [FAILED] Done with errors: %MODE%
exit /b 1
