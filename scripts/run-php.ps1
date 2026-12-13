[CmdletBinding()]
param(
    [string]$Php = 'php'
)

# Runs the PHP terminal version. On Windows it turns on PHP's FFI extension for
# this run, which the game uses to read keys and play sound.

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$source = Join-Path $projectRoot 'src\TI-Man.php'

if (-not (Get-Command $Php -ErrorAction SilentlyContinue)) {
    throw "PHP was not found. Install PHP 8.1 or later, or pass its path with -Php."
}
if (-not (Test-Path -LiteralPath $source -PathType Leaf)) {
    throw "Source file not found: $source"
}

& $Php -d extension=ffi -d ffi.enable=true $source
exit $LASTEXITCODE
