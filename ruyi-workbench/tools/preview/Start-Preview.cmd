@echo off
setlocal EnableExtensions DisableDelayedExpansion
REM Only in packages of a preview (tools\package-offline.ps1). Starts this preview with a data folder of its own,
REM .ruyi-workbench-preview in the folder of the user. The data of the installed Ruyi (.ruyi-workbench) is not opened,
REM so both can run at the same time. Start-Workbench.cmd beside this file opens the usual data instead.
REM ASCII and CRLF, like the other launchers. Paths stay in variables, so spaces and Chinese names are no matter.
set "WIN_CLAUDE_WORKBENCH_HOME="
set "RUYI_HOME=%USERPROFILE%\.ruyi-workbench-preview"
call "%~dp0Start-Workbench.cmd"
exit /b %ERRORLEVEL%
