[CmdletBinding()]
param(
    [switch]$BuildOnly,
    [string]$Nasm = 'nasm',
    [string]$Gcc = 'gcc'
)

# Builds the native Windows x86-64 assembly version with NASM and links it
# with MinGW-w64 gcc against the Win32 API (user32, gdi32, winmm, kernel32).

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$source = Join-Path $projectRoot 'src\TI-Man.asm'
$buildDirectory = Join-Path $projectRoot 'build'
$object = Join-Path $buildDirectory 'TI-Man-x64.obj'
$output = Join-Path $buildDirectory 'TI-Man-x64.exe'

if (-not (Test-Path -LiteralPath $source -PathType Leaf)) {
    throw "Source file not found: $source"
}
$nasmCommand = Get-Command $Nasm -ErrorAction SilentlyContinue
if (-not $nasmCommand) {
    throw 'NASM was not found. Install it (for example: winget install NASM.NASM) or pass -Nasm.'
}
$gccCommand = Get-Command $Gcc -ErrorAction SilentlyContinue
if (-not $gccCommand) {
    throw 'MinGW-w64 gcc was not found. Install it (for example: winget install BrechtSanders.WinLibs.POSIX.UCRT) or pass -Gcc.'
}
if (-not (Test-Path -LiteralPath $buildDirectory -PathType Container)) {
    New-Item -ItemType Directory -Path $buildDirectory | Out-Null
}

& $nasmCommand.Source -f win64 -Werror -o $object $source
if ($LASTEXITCODE -ne 0) {
    throw "NASM failed with exit code $LASTEXITCODE."
}
& $gccCommand.Source -mwindows -s -o $output $object -luser32 -lgdi32 -lwinmm -lkernel32
if ($LASTEXITCODE -ne 0) {
    throw "Linking failed with exit code $LASTEXITCODE."
}
Write-Host "Built $output"

if (-not $BuildOnly) {
    Start-Process -FilePath $output
}
