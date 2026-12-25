$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$destination = Join-Path $root 'RuyiTower.exe'
& $csc @('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/main:RuyiDesktop.TowerWindow',
  '/r:System.dll','/r:System.Core.dll','/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/r:System.Web.Extensions.dll',
  "/resource:$PSScriptRoot\tower-transport.js,TowerTransport", "/win32icon:$PSScriptRoot\ruyi.ico", "/resource:$PSScriptRoot\ruyi.ico,RuyiIcon", "/win32manifest:$PSScriptRoot\app.manifest", "/out:$destination") (Join-Path $PSScriptRoot 'RuyiDesktop.cs') (Join-Path $PSScriptRoot 'DesktopLifetimeHost.cs') (Join-Path $PSScriptRoot 'TowerWindow.cs')
if ($LASTEXITCODE -ne 0) {throw 'Ruyi Tower build failed'}
if (!(Test-Path -LiteralPath (Join-Path $root 'WebView2Loader.dll'))) {
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'WebView2Loader.dll') -Destination $root
}
