[CmdletBinding()]
param(
    [switch]$BuildOnly
)

# Builds the Windows VB.NET version with the Visual Basic compiler that ships
# with the .NET Framework 4.x, so no SDK or Visual Studio is needed.

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$source = Join-Path $projectRoot 'src\TI-Man-VBNET.vb'
$buildDirectory = Join-Path $projectRoot 'build'
$output = Join-Path $buildDirectory 'TI-MAN_VBNET.exe'

$vbc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\vbc.exe'
if (-not (Test-Path -LiteralPath $vbc -PathType Leaf)) {
    $vbc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\vbc.exe'
}
if (-not (Test-Path -LiteralPath $vbc -PathType Leaf)) {
    throw 'The .NET Framework 4.x Visual Basic compiler (vbc.exe) was not found.'
}
if (-not (Test-Path -LiteralPath $source -PathType Leaf)) {
    throw "Source file not found: $source"
}
if (-not (Test-Path -LiteralPath $buildDirectory -PathType Container)) {
    New-Item -ItemType Directory -Path $buildDirectory | Out-Null
}

& $vbc -nologo -warnaserror+ -optimize+ -target:winexe "-out:$output" `
    -r:System.Windows.Forms.dll -r:System.Drawing.dll $source
if ($LASTEXITCODE -ne 0) {
    throw "VB.NET compilation failed with exit code $LASTEXITCODE."
}
Write-Host "Built $output"

if (-not $BuildOnly) {
    Start-Process -FilePath $output
}
