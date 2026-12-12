@echo off
cd /d "%~dp0"
echo Abriendo la vista previa de la PWA en http://127.0.0.1:5199 ...
echo (Deja esta ventana abierta mientras se use. Para pararla: cierra la ventana.)
call npx vite --config vite.pwa-preview.config.js > pwa-preview-log.txt 2>&1
