@echo off
title LEXOS CODEX - Installation
echo.
echo   LEXOS CODEX - Installation depuis le terminal
echo   -------------------------------------------
echo.
where npm >nul 2>nul
if errorlevel 1 (
  echo [ERREUR] Node.js / npm introuvable.
  echo Installe Node.js depuis https://nodejs.org puis relance ce script.
  echo.
  pause
  exit /b 1
)
echo [1/3] Installation des dependances...
call npm.cmd install
if errorlevel 1 (
  echo [ERREUR] npm install a echoue.
  pause
  exit /b 1
)
echo [2/3] Compilation de l'application...
call npm.cmd run build
if errorlevel 1 (
  echo [ERREUR] La compilation a echoue.
  pause
  exit /b 1
)
echo [3/3] Lancement sur http://localhost:4173 ...
start "" http://localhost:4173
call npx.cmd vite preview --port 4173 --strictPort
