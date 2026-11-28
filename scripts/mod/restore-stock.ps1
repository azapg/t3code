# Puts back the unmodified server.asar saved by apply-to-desktop.ps1 for the installed version.
$ErrorActionPreference = "Stop"
$resources = Join-Path $env:LOCALAPPDATA "Programs/t3code/resources"
$work = Join-Path $env:USERPROFILE "t3code-mod"
$asarTools = Join-Path $work "tools"
$env:PATH = "$(Join-Path $env:USERPROFILE 'tools/node-v26.13.1-win-x64');$env:PATH"

$version = node -e @"
const asar = require(require('path').join(process.argv[1], 'node_modules/@electron/asar'));
console.log(JSON.parse(asar.extractFile(process.argv[2], 'package.json').toString()).version);
"@ $asarTools (Join-Path $resources "app.asar")
$stock = Join-Path $work "stock/$version/server.asar"
if (-not (Test-Path $stock)) { throw "No saved stock server.asar for $version." }

$installed = Join-Path $resources "server.asar"
$previous = Join-Path $resources "server.asar.previous"
Remove-Item $previous -Force -ErrorAction SilentlyContinue
Move-Item $installed $previous
Copy-Item $stock $installed
Remove-Item $previous -Force -ErrorAction SilentlyContinue
Write-Host "Restored stock server.asar for $version. Restart T3 Code." -ForegroundColor Green
