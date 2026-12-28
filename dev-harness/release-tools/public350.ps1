# public350.ps1 - the public copies of the two packages and their checksums in C:\ry\publish350 (a new folder). Stops when they are not the tested ones.
$ErrorActionPreference = 'Stop'; $Ry = if ($env:RY_ROOT) { $env:RY_ROOT.Replace('/', '\') } else { 'C:\ry' }
$q = Get-Content -Raw -Encoding utf8 "$Ry\pack\qa350b\validation.json" | ConvertFrom-Json; if (-not $q.complete -or $q.failures) { throw 'the second round did not pass' }
New-Item -ItemType Directory "$Ry\publish350" | Out-Null
foreach ($k in 'full','slim') { Copy-Item "$Ry\pack\wb350\ruyi-workbench\dist\Ruyi-$k.zip" "$Ry\publish350\Ruyi-v3.5.0-$k.zip"
  if ((Get-FileHash "$Ry\publish350\Ruyi-v3.5.0-$k.zip").Hash.ToLower() -ne $q.packages.$k.zipSha256) { throw "Ruyi-$k.zip is not the tested one" } }
Get-ChildItem "$Ry\publish350\*.zip" | Sort-Object Name | ForEach-Object { "$((Get-FileHash $_).Hash.ToLower())  $($_.Name)" } | Set-Content -Encoding ascii "$Ry\publish350\Ruyi-v3.5.0-SHA256SUMS.txt"
Get-Content "$Ry\publish350\Ruyi-v3.5.0-SHA256SUMS.txt"
