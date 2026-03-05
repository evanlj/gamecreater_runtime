@echo off
setlocal

REM ============================================================================
REM gamecreater_runtime web startup (single command)
REM ----------------------------------------------------------------------------
REM Usage:
REM   start-web.bat               -> build + start
REM   start-web.bat --skip-build  -> start only
REM   start-web.bat --doctor      -> print effective config only
REM ============================================================================

chcp 65001 >nul
cd /d "%~dp0"

set "ROOT_DIR=%cd%"
set "DEFAULT_SOURCE_ENV=%ROOT_DIR%\..\.env"

set "MODE_ARG=%~1"
set "SKIP_BUILD=0"
set "DOCTOR_ONLY=0"

if /I "%MODE_ARG%"=="--skip-build" set "SKIP_BUILD=1"
if /I "%MODE_ARG%"=="--doctor" (
  set "SKIP_BUILD=1"
  set "DOCTOR_ONLY=1"
)

REM --------------------------------------------------------------------------
REM Auto defaults (no manual set needed)
REM --------------------------------------------------------------------------
if "%GAME_SPEC_LLM_CONFIG_SOURCE%"=="" set "GAME_SPEC_LLM_CONFIG_SOURCE=source-db"
if /I "%GAME_SPEC_LLM_CONFIG_SOURCE%"=="source-db" (
  if "%SOURCE_PROJECT_ENV_PATH%"=="" set "SOURCE_PROJECT_ENV_PATH=%DEFAULT_SOURCE_ENV%"
)

echo.
echo [INFO] Effective runtime config:
echo [INFO]   GAME_SPEC_LLM_CONFIG_SOURCE=%GAME_SPEC_LLM_CONFIG_SOURCE%
if /I "%GAME_SPEC_LLM_CONFIG_SOURCE%"=="source-db" (
  echo [INFO]   SOURCE_PROJECT_ENV_PATH=%SOURCE_PROJECT_ENV_PATH%
  if not "%RUNTIME_WEB_HEALTH_PROJECT_ID%"=="" (
    echo [INFO]   RUNTIME_WEB_HEALTH_PROJECT_ID=%RUNTIME_WEB_HEALTH_PROJECT_ID%
  )
)
if /I "%GAME_SPEC_LLM_CONFIG_SOURCE%"=="file" (
  echo [INFO]   runtime-model-config.json=%ROOT_DIR%\runtime-model-config.json
  if not exist "%ROOT_DIR%\runtime-model-config.json" (
    echo [ERROR] file mode requires runtime-model-config.json
    goto fail
  )
)
if /I "%GAME_SPEC_LLM_CONFIG_SOURCE%"=="env" (
  echo [INFO]   GAME_SPEC_LLM_MODEL=%GAME_SPEC_LLM_MODEL%
  if "%GAME_SPEC_LLM_API_KEY%"=="" (
    echo [ERROR] env mode requires GAME_SPEC_LLM_API_KEY
    goto fail
  )
  if "%GAME_SPEC_LLM_MODEL%"=="" (
    echo [ERROR] env mode requires GAME_SPEC_LLM_MODEL
    goto fail
  )
)
if /I not "%GAME_SPEC_LLM_CONFIG_SOURCE%"=="source-db" if /I not "%GAME_SPEC_LLM_CONFIG_SOURCE%"=="file" if /I not "%GAME_SPEC_LLM_CONFIG_SOURCE%"=="env" (
  echo [ERROR] GAME_SPEC_LLM_CONFIG_SOURCE must be source-db ^| file ^| env
  goto fail
)

if "%DOCTOR_ONLY%"=="1" (
  echo [OK] Doctor check passed. No build/start executed.
  exit /b 0
)

if "%SKIP_BUILD%"=="1" goto run

echo.
echo [INFO] Building runtime before starting web server...
cmd /c ".\start-runtime.bat build"
if errorlevel 1 (
  echo [ERROR] Build failed. Web server not started.
  goto fail
)

:run
echo.
echo [INFO] Starting web acceptance server...
echo [INFO] Open: http://127.0.0.1:3900/acceptance
echo [INFO] Health: http://127.0.0.1:3900/health
cmd /c "npm run start:web"
exit /b %errorlevel%

:fail
echo.
echo [FAILED] start-web.bat aborted.
exit /b 1
