@echo off
rem Fabrique PJPoche.exe a la racine du projet.
cd /d "%~dp0"
rem Rust installe ailleurs que par defaut : ce fichier facultatif, propre a chaque PC, regle les chemins.
if exist "%~dp0rust-local.bat" call "%~dp0rust-local.bat"
cargo build --release --locked || exit /b 1
copy /y target\release\pjpoche.exe ..\PJPoche.exe
