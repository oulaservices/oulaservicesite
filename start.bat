@echo off
chcp 65001 >nul
echo تشغيل المتجر...
start "" http://localhost:3000
node server.js
pause
