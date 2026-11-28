# Builds this fork's web client and puts it into the installed T3 Code desktop app.
#
#   pwsh scripts/mod/apply-to-desktop.ps1            # rebase onto the installed build, build, install
#   pwsh scripts/mod/apply-to-desktop.ps1 -NoRebase  # build the branch as it is
#   pwsh scripts/mod/restore-stock.ps1               # put the original client back
#
# Only apps/server/dist/client inside resources/server.asar changes. The client is rebased onto
# the exact commit the installed app was built from, so it always matches the bundled server.
# A desktop update replaces server.asar, so run this again after T3 Code updates.
param(
  [switch]$NoRebase,
  [string]$Branch = "model-picker-minimal",
  [string]$BaseTag = "mod-base"
)
$ErrorActionPreference = "Stop"

$repo = (Resolve-Path "$PSScriptRoot/../..").Path
$resources = Join-Path $env:LOCALAPPDATA "Programs/t3code/resources"
$work = Join-Path $env:USERPROFILE "t3code-mod"
$asarTools = Join-Path $work "tools"
$nodeDir = Join-Path $env:USERPROFILE "tools/node-v26.13.1-win-x64"
$pnpmDir = Join-Path $env:USERPROFILE "tools/pnpm12"
$env:PATH = "$nodeDir;$pnpmDir;$env:PATH"

function Step($text) { Write-Host "==> $text" -ForegroundColor Cyan }

if (-not (Test-Path (Join-Path $asarTools "node_modules/@electron/asar"))) {
  Step "Installing @electron/asar into $asarTools"
  New-Item -ItemType Directory -Force $asarTools | Out-Null
  Push-Location $asarTools
  npm init -y | Out-Null
  npm install @electron/asar@3.4.1 | Out-Null
  Pop-Location
}

Step "Reading the installed build"
$manifest = node -e @"
const asar = require(require('path').join(process.argv[1], 'node_modules/@electron/asar'));
const pkg = JSON.parse(asar.extractFile(process.argv[2], 'package.json').toString());
console.log(JSON.stringify({ version: pkg.version, commit: pkg.t3codeCommitHash }));
"@ $asarTools (Join-Path $resources "app.asar") | ConvertFrom-Json
Write-Host "    T3 Code $($manifest.version) at $($manifest.commit)"

if (-not $NoRebase) {
  Step "Rebasing $Branch onto $($manifest.commit)"
  git -C $repo fetch origin --quiet
  $commit = git -C $repo rev-parse "$($manifest.commit)^{commit}"
  $base = git -C $repo rev-parse "$BaseTag^{commit}"
  if ($commit -ne $base) {
    git -C $repo rebase --onto $commit $BaseTag $Branch
    if ($LASTEXITCODE -ne 0) {
      throw "Rebase stopped on a conflict. Resolve it in $repo, run 'git rebase --continue', move the tag with 'git tag -f $BaseTag $commit', then rerun with -NoRebase."
    }
    git -C $repo tag -f $BaseTag $commit | Out-Null
  } else {
    Write-Host "    already on it"
  }
}

Step "Installing dependencies"
Push-Location $repo
pnpm install --frozen-lockfile --reporter=silent
if ($LASTEXITCODE -ne 0) { throw "pnpm install failed" }
if (-not (Test-Path ".env")) { Copy-Item ".env.example" ".env" }

Step "Building the web client"
# The same public values the official nightly bakes in (read from its bundle).
$env:APP_VERSION = $manifest.version
$env:T3CODE_DESKTOP_UPDATE_REPOSITORY = "pingdotgg/t3code"
$env:T3CODE_WEB_SOURCEMAP = "false"
$env:VITE_RELAY_OTLP_TRACES_URL = "https://us-east-1.aws.edge.axiom.co/v1/traces"
$env:VITE_RELAY_OTLP_TRACES_DATASET = "t3-code-relay-traces-prod"
$env:VITE_RELAY_OTLP_TRACES_TOKEN = "xaat-8933d243-83eb-4ce0-86ba-8cdd018387c5"
pnpm -C apps/web build | Out-File (Join-Path $work "web-build.log")
if ($LASTEXITCODE -ne 0) { throw "Web build failed; see $work/web-build.log" }
Remove-Item -Recurse -Force "apps/web/dist/.well-known" -ErrorAction SilentlyContinue
Pop-Location

$stock = Join-Path $work "stock/$($manifest.version)"
$installed = Join-Path $resources "server.asar"
if (-not (Test-Path (Join-Path $stock "server.asar"))) {
  Step "Saving the stock server.asar"
  New-Item -ItemType Directory -Force $stock | Out-Null
  Copy-Item $installed (Join-Path $stock "server.asar")
}

Step "Repacking server.asar"
$out = Join-Path $work "build"
node (Join-Path $PSScriptRoot "repack-server-asar.cjs") $asarTools (Join-Path $stock "server.asar") (Join-Path $repo "apps/web/dist") $out
if ($LASTEXITCODE -ne 0) { throw "Repack failed verification; nothing was installed." }

Step "Installing into $resources"
# Windows lets a running app's open file be renamed, so this works with T3 Code open:
# the running server keeps the old file, and the next launch reads the new one.
$previous = Join-Path $resources "server.asar.previous"
Remove-Item $previous -Force -ErrorAction SilentlyContinue
Move-Item $installed $previous
try {
  Copy-Item (Join-Path $out "server.asar") $installed
} catch {
  Move-Item $previous $installed
  throw
}
Remove-Item $previous -Force -ErrorAction SilentlyContinue
Write-Host "Done. Restart T3 Code to load the patched picker." -ForegroundColor Green
