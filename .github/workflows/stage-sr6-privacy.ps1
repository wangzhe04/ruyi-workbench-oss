$ErrorActionPreference = 'Stop'
$package = 'C:\sr6\package'
$temp = 'C:\sr6\tmp'
New-Item -ItemType Directory -Path $package,$temp | Out-Null
$source = (Resolve-Path 'ruyi-workbench').Path
$names = [Collections.Generic.List[string]]::new()
foreach ($area in 'app','config') {
    foreach ($file in Get-ChildItem -LiteralPath (Join-Path $source $area) -Recurse -File) {
        $names.Add([IO.Path]::GetRelativePath($source,$file.FullName).Replace('\','/'))
    }
}
$names.Add('package.json')
$names.Add('tools/external-bot-gateway.js')
$names.Sort([StringComparer]::Ordinal)
$manifest = [Text.StringBuilder]::new()
foreach ($name in $names) {
    $target = Join-Path $package $name
    [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target)) | Out-Null
    [IO.File]::Copy((Join-Path $source $name),$target)
    $digest = (Get-FileHash -LiteralPath $target).Hash.ToLowerInvariant()
    [void]$manifest.Append($name).Append("`t").Append($digest).Append("`n")
}
$sha = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($manifest.ToString()))).ToLowerInvariant()
if ($names.Count -ne 283 -or $sha -ne '36b0796ae4006db6b0f121fa8179fa60921fa7ba9bd0f21bcc4a0c260d95cd00') { throw "Privacy inputs differ from the corrected Slim ($($names.Count) / $sha)" }
$node = Join-Path $package 'runtime/node/node.exe'
New-Item -Type Directory -Path ([IO.Path]::GetDirectoryName($node)) | Out-Null
Invoke-WebRequest -Uri 'https://nodejs.org/download/release/v24.14.0/win-x64/node.exe' -OutFile $node
$binary = (Get-FileHash -LiteralPath $node).Hash.ToLowerInvariant()
if ($binary -ne '63c259c81e5d472b5f11c8d506070130cb04a1ecf84b80377a34ed6ec9048088') { throw 'Packaged Node digest mismatch' }
$os = Get-CimInstance Win32_OperatingSystem
$receipt = [ordered]@{os=$os.Caption; build=$os.BuildNumber; arch=$env:PROCESSOR_ARCHITECTURE; image=$env:ImageVersion; source=$env:GITHUB_SHA; files=$names.Count; entriesSha256=$sha; nodeSha256=$binary}
$receipt | ConvertTo-Json | Tee-Object -FilePath 'C:\sr6\environment.json'
@("TEMP=$temp","TMP=$temp","SR6_PACKAGE=$package","SR6_NODE=$node") >> $env:GITHUB_ENV
