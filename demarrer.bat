@echo off
chcp 65001 >nul
title PJPoche
cd /d "%~dp0relais"
if errorlevel 1 goto dossier

where node >nul 2>nul
if errorlevel 1 goto sansnode

if exist "node_modules\ws\package.json" goto lancer
echo Premier lancement : installation en cours, patientez...
call npm.cmd install --omit=dev --no-fund --no-audit
if errorlevel 1 goto echec

:lancer
node serveur.js
echo.
echo Le serveur est arrete.
pause
exit /b

:sansnode
echo Node.js est introuvable. Installez la version LTS depuis https://nodejs.org
echo puis relancez ce fichier.
pause
exit /b 1

:dossier
echo Dossier "relais" introuvable. Avez-vous bien extrait tout le fichier .zip ?
pause
exit /b 1

:echec
echo L'installation a echoue. Verifiez la connexion Internet, puis relancez ce fichier.
pause
exit /b 1
