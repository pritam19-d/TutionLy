@echo off
REM Builds a standalone debug APK (JS bundle embedded, no Metro needed).
REM Output: TutionLy-debug.apk (copy of android\app\build\outputs\apk\debug\app-debug.apk)
REM Optional: set ABIS=arm64-v8a,x86_64 before running (default arm64-v8a = modern phones).
setlocal
set "ROOT=%~dp0"
cd /d "%ROOT%"
if not exist "%ROOT%node_modules" (call npm ci || exit /b 1)
call npx jest --silent || exit /b 1
if "%ABIS%"=="" set ABIS=arm64-v8a
cd /d "%ROOT%android"
call "%ROOT%android\gradlew.bat" assembleDebug -PreactNativeArchitectures=%ABIS% || exit /b 1
copy /y "%ROOT%android\app\build\outputs\apk\debug\app-debug.apk" "%ROOT%TutionLy-debug.apk" >nul || exit /b 1
echo.
echo APK: %ROOT%TutionLy-debug.apk
