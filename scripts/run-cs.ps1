[CmdletBinding()]
param(
    [switch]$BuildOnly
)

# Builds the Windows C# version with the C# compiler that ships with the
# .NET Framework 4.x, so no SDK or Visual Studio is needed.

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$source = Join-Path $projectRoot 'src\TI-Man.cs'
$buildDirectory = Join-Path $projectRoot 'build'
$output = Join-Path $buildDirectory 'TI-MAN_CS.exe'

$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $csc -PathType Leaf)) {
    $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'
}
if (-not (Test-Path -LiteralPath $csc -PathType Leaf)) {
    throw 'The .NET Framework 4.x C# compiler (csc.exe) was not found.'
}
if (-not (Test-Path -LiteralPath $source -PathType Leaf)) {
    throw "Source file not found: $source"
}
if (-not (Test-Path -LiteralPath $buildDirectory -PathType Container)) {
    New-Item -ItemType Directory -Path $buildDirectory | Out-Null
}

& $csc -nologo -warnaserror -optimize+ -target:winexe "-out:$output" `
    -r:System.Windows.Forms.dll -r:System.Drawing.dll $source
if ($LASTEXITCODE -ne 0) {
    throw "C# compilation failed with exit code $LASTEXITCODE."
}
Write-Host "Built $output"

if (-not $BuildOnly) {
    Start-Process -FilePath $output
}
