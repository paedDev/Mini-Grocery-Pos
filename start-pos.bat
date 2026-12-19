@echo off
title SariPOS - Offline Mini Grocery POS
cd /d "%~dp0"

if not exist "dist\index.html" (
  echo Building POS frontend for offline use...
  call npm.cmd run build
  if errorlevel 1 (
    echo Build failed! Press any key to exit.
    pause >nul
    exit /b 1
  )
)

echo Starting Offline Mini Grocery POS on http://localhost:3001 ...
start "" "http://localhost:3001"
call npm.cmd start
pause
