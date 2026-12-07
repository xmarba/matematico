@echo off
chcp 65001 >nul
cd /d "%~dp0"
if exist "%~dp0node\node.exe" (
  "%~dp0node\node.exe" server.js
  pause
  exit /b
)
where node >nul 2>nul || (echo Node.js nenalezen. Viz README: slozka "node" s node.exe nebo instalace z https://nodejs.org & pause & exit /b)
node server.js
pause
