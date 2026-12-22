@echo off
title SwiftMed Unified Server
setlocal

echo ==========================================
echo   SwiftMed - Build and Start Server
echo ==========================================

set "PATH=C:\nodejs;%PATH%"
set "CHROME_EXE=C:\Program Files\Google\Chrome\Application\chrome.exe"

netstat -ano | findstr ":5000 " | findstr "LISTENING" >nul 2>&1
if not errorlevel 1 (
    echo SwiftMed server is ALREADY running on http://localhost:5000
    echo Opening http://localhost:5000 in Google Chrome...
    if exist "%CHROME_EXE%" (
        start "" "%CHROME_EXE%" "http://localhost:5000"
    ) else (
        start "" "http://localhost:5000"
    )
    pause
    exit /b 0
)

cd /d "%~dp0frontend"
if not exist "dist\index.html" (
    echo Building frontend production bundle...
    call npm.cmd run build
    if errorlevel 1 (
        echo Frontend build failed.
        pause
        exit /b 1
    )
) else (
    echo Frontend dist found. Skipping build.
)

cd /d "%~dp0backend"
echo Starting SwiftMed unified server on http://localhost:5000 ...
if exist "%CHROME_EXE%" (
    start "" /b cmd /c "timeout /t 3 /nobreak >nul & start "" "%CHROME_EXE%" "http://localhost:5000""
) else (
    start "" /b cmd /c "timeout /t 3 /nobreak >nul & start "" "http://localhost:5000""
)

node src/server.js

pause
