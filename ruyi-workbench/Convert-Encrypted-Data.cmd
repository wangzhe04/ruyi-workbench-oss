@echo off
chcp 65001 >nul 2>&1
setlocal EnableExtensions DisableDelayedExpansion
REM Turns the encrypted data of Ruyi 3.1 into normal data. ASCII only: cmd.exe reads this file in any code page.
REM Everything it says to the user comes from converter\convert.cjs. See converter\README.md.
set "RUYI_ROOT=%~dp0"
set "RUYI_NODE=%RUYI_ROOT%runtime\node\node.exe"
if not exist "%RUYI_NODE%" set "RUYI_NODE=node"
if not exist "%RUYI_ROOT%converter\convert.cjs" (
  echo [Ruyi] PACKAGE INCOMPLETE - missing: converter\convert.cjs
  pause
  exit /b 1
)
"%RUYI_NODE%" "%RUYI_ROOT%converter\convert.cjs" %*
set "RUYI_EXIT=%ERRORLEVEL%"
echo.
if "%~1"=="" pause
exit /b %RUYI_EXIT%
