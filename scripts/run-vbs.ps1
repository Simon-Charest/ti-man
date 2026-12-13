[CmdletBinding()]
param()

# Runs the VBScript version, an HTML Application, with the mshta.exe host that
# ships with Windows. Double-clicking src\TI-Man.hta does the same.

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$page = Join-Path $projectRoot 'src\TI-Man.hta'
$mshta = Join-Path $env:WINDIR 'System32\mshta.exe'

if (-not (Test-Path -LiteralPath $mshta -PathType Leaf)) {
    throw 'mshta.exe was not found. The VBScript version needs Windows with VBScript enabled.'
}
if (-not (Test-Path -LiteralPath $page -PathType Leaf)) {
    throw "Page not found: $page"
}

Start-Process -FilePath $mshta -ArgumentList "`"$page`""
