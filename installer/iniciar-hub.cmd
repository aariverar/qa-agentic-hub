@echo off
rem Inicia TSOFT QA Agentic Hub con el Node, el Python y el Chromium que trae la instalación.
title TSOFT QA Agentic Hub
set "QA_HUB_HOME=%~dp0"
if "%QA_HUB_HOME:~-1%"=="\" set "QA_HUB_HOME=%QA_HUB_HOME:~0,-1%"
"%QA_HUB_HOME%\runtime\node\node.exe" "%QA_HUB_HOME%\app\server\index.js"
if errorlevel 1 (
  echo.
  echo El hub se detuvo con un error. Revisa el mensaje de arriba.
  pause
)
