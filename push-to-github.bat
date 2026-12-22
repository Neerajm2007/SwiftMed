@echo off
title SwiftMed - Push to GitHub
setlocal

echo ==========================================
echo   SwiftMed - Push Latest Commit to GitHub
echo ==========================================

cd /d "%~dp0"
git status -sb
echo.
echo Pushing main to origin...
git push origin main

if errorlevel 1 (
    echo.
    echo Push failed. Check your GitHub login or run "git push origin main" in Git Bash.
) else (
    echo.
    echo Push succeeded! You can now deploy on Render or Replit.
)

pause
