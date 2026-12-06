@echo off
REM Builds the small, signed release APK (R8-shrunk, compressed). Output: TutionLy.apk
REM Signing values must be in %USERPROFILE%\.gradle\gradle.properties or environment variables (see README.md).
REM Optional: set ABIS=arm64-v8a,x86_64 before running (default arm64-v8a = modern phones).
setlocal
set "ROOT=%~dp0"
cd /d "%ROOT%"
if "%TUTIONLY_STORE_FILE%"=="" (
  findstr /c:"TUTIONLY_STORE_FILE" "%USERPROFILE%\.gradle\gradle.properties" >nul 2>&1 || (echo Signing not configured. See README.md - Release signing. & exit /b 1)
)
if not exist "%ROOT%node_modules" (call npm ci || exit /b 1)
call npx jest --silent || exit /b 1
if "%ABIS%"=="" set ABIS=arm64-v8a
cd /d "%ROOT%android"
call "%ROOT%android\gradlew.bat" assembleRelease -PreactNativeArchitectures=%ABIS% || exit /b 1
copy /y "%ROOT%android\app\build\outputs\apk\release\app-release.apk" "%ROOT%TutionLy.apk" >nul || exit /b 1
echo.
echo APK: %ROOT%TutionLy.apk
