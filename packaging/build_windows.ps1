<#
.SYNOPSIS
    Build the TAOAS Windows app and its download zip.

.DESCRIPTION
    1. Builds the frontend (npm ci, npm run build) into frontend/dist.
    2. Builds TAOAS.exe with PyInstaller (packaging/taoas.spec) into
       packaging/dist/TAOAS.
    3. Creates packaging/dist/TAOAS-v<version>-windows-x64.zip with the TAOAS
       folder and README-FIRST.txt.

    Run it from any folder on Windows, in PowerShell:

        python -m pip install -r backend/requirements.txt -r packaging/requirements-build.txt
        .\packaging\build_windows.ps1

    Needs Python 3.11+ and Node.js LTS on the PATH. Works in Windows
    PowerShell 5.1 and PowerShell 7. See packaging/README.md.

.PARAMETER SkipFrontendBuild
    Use the existing frontend/dist instead of running npm ci and npm run build.
#>
param(
    [switch]$SkipFrontendBuild
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

# Run a program (npm, python) and stop if it fails. PowerShell does not stop by
# itself when an outside program returns an error code.
function Invoke-Step {
    param(
        [string]$Description,
        [scriptblock]$Command
    )
    Write-Host ""
    Write-Host "==> $Description" -ForegroundColor Cyan
    & $Command
    if ($LASTEXITCODE -ne 0) {
        throw "$Description failed (exit code $LASTEXITCODE)."
    }
}

$PackagingDir = $PSScriptRoot
$RepoRoot = Split-Path -Parent $PackagingDir
$FrontendDir = Join-Path $RepoRoot "frontend"
$BackendDir = Join-Path $RepoRoot "backend"
$OutputDir = Join-Path $PackagingDir "dist"
$WorkDir = Join-Path $PackagingDir "build"

# ----- Version: frontend/package.json and backend/app/__init__.py must agree -----
$Version = (Get-Content (Join-Path $FrontendDir "package.json") -Raw | ConvertFrom-Json).version
Push-Location $BackendDir
try {
    $BackendVersion = (python -c "import app; print(app.__version__)")
    if ($LASTEXITCODE -ne 0) { throw "Could not read the backend version. Is Python installed?" }
}
finally {
    Pop-Location
}
if ($BackendVersion -ne $Version) {
    throw "Version mismatch: frontend/package.json has $Version but backend/app/__init__.py has $BackendVersion."
}
# "0.1.0-ea" -> "v0.1.0 EA" (same rule as frontend/src/lib/version.ts)
$VersionParts = $Version.Split("-", 2)
$DisplayVersion = "v" + $VersionParts[0]
if ($VersionParts.Length -gt 1) { $DisplayVersion += " " + $VersionParts[1].ToUpper() }
$ZipPath = Join-Path $OutputDir "TAOAS-v$Version-windows-x64.zip"
Write-Host "Building TAOAS $DisplayVersion ($Version)"

# ----- 1. Frontend -----
if (-not $SkipFrontendBuild) {
    Push-Location $FrontendDir
    try {
        Invoke-Step "Install frontend packages (npm ci)" { npm ci }
        Invoke-Step "Build the frontend (npm run build)" { npm run build }
    }
    finally {
        Pop-Location
    }
}
if (-not (Test-Path (Join-Path $FrontendDir "dist\index.html"))) {
    throw "frontend/dist/index.html is missing. Run without -SkipFrontendBuild."
}

# ----- 2. TAOAS.exe -----
if (Test-Path $OutputDir) { Remove-Item $OutputDir -Recurse -Force }
Invoke-Step "Build TAOAS.exe (PyInstaller)" {
    python -m PyInstaller (Join-Path $PackagingDir "taoas.spec") --noconfirm --clean --distpath $OutputDir --workpath $WorkDir
}
$ExePath = Join-Path $OutputDir "TAOAS\TAOAS.exe"
if (-not (Test-Path $ExePath)) { throw "PyInstaller did not create $ExePath." }

# ----- 3. Download zip -----
Invoke-Step "Create $(Split-Path -Leaf $ZipPath)" {
    python (Join-Path $PackagingDir "make_zip.py") (Join-Path $OutputDir "TAOAS") (Join-Path $PackagingDir "README-FIRST.txt") $DisplayVersion $ZipPath
}

$SizeMb = [math]::Round((Get-Item $ZipPath).Length / 1MB, 1)
Write-Host ""
Write-Host "Done: $ZipPath ($SizeMb MB)" -ForegroundColor Green
Write-Host "Try it: $ExePath"
