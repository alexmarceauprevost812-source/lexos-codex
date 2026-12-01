@echo off
title LEXOS CODEX - Demarrage
cd /d "%~dp0"

echo.
echo   LEXOS CODEX - Demarrage
echo   ---------------------
echo.

if not exist dist\index.html (
  echo Compilation necessaire...
  call npm.cmd run build
  if errorlevel 1 (
    echo [ERREUR] La compilation a echoue.
    pause
    exit /b 1
  )
)

echo Serveur en arriere-plan sur http://localhost:4173
echo (fenetre minimisee "LEXOS CODEX Serveur" — la fermer arretera l'app)
start "LEXOS CODEX Serveur" /min cmd /c "npx.cmd vite preview --port 4173 --strictPort"

ping -n 4 127.0.0.1 >nul
start "" http://localhost:4173
echo.
echo C'est pret — le terminal se ferme, le serveur continue.
ping -n 4 127.0.0.1 >nul
