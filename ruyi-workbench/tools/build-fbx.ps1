param([string]$Destination = (Join-Path $PSScriptRoot '..\resources\native-fbx'))

$ErrorActionPreference = 'Stop'
$source = Join-Path $PSScriptRoot 'native-fbx'
# Several compilers may be on PATH (hosted runners have two); take the first one, as the shell would.
$compiler = Get-Command gcc.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if (!$compiler) { throw 'Building the FBX reader requires a Windows x64 MinGW-w64 gcc.exe on PATH.' }
if ((& $compiler.Source -dumpmachine) -notmatch '^x86_64-.*mingw') { throw 'The FBX reader requires an x64 Windows compiler.' }
New-Item -ItemType Directory -Force -Path $Destination | Out-Null
$output = Join-Path $Destination 'ruyi-fbx-inspect.exe'
& $compiler.Source -std=c11 -O2 -static '-Wl,--no-insert-timestamp' -o $output (Join-Path $source 'inspect.c') (Join-Path $source 'vendor\ufbx.c') -lm
if ($LASTEXITCODE -ne 0) { throw 'Building the FBX reader failed.' }
Copy-Item -LiteralPath (Join-Path $source 'vendor\LICENSE') -Destination (Join-Path $Destination 'ufbx-LICENSE.txt') -Force
