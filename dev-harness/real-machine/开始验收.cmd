@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul 2>&1
if not exist "%~dp0node\node.exe" (
  echo The file node\node.exe is missing. Extract the whole ZIP first, then run this file again.
  pause
  exit /b 2
)
"%~dp0node\node.exe" "%~dp0check.cjs" %*
pause
