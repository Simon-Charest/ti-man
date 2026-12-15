[CmdletBinding()]
param(
    [int]$Port = 3000,
    [switch]$Lan,
    [switch]$NoBrowser,
    [string]$Node = 'node'
)

# Runs the TI-King game server and opens the game in the default browser.
# -Lan listens on every network address so other computers can join.
# Press Ctrl+C to stop the server.

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$gameRoot = Join-Path $projectRoot 'TI-King'
$server = Join-Path $gameRoot 'server\server.js'

if (-not (Get-Command $Node -ErrorAction SilentlyContinue)) {
    throw "Node.js was not found. Install Node.js 18 or later, or pass its path with -Node."
}
if (-not (Test-Path -LiteralPath $server -PathType Leaf)) {
    throw "Server file not found: $server"
}

$listen = if ($Lan) { '0.0.0.0' } else { '127.0.0.1' }
$url = "http://localhost:$Port/"

$oldPort = $env:PORT
$oldHost = $env:HOST
$env:PORT = "$Port"
$env:HOST = $listen
try {
    $process = Start-Process -FilePath $Node -ArgumentList "`"$server`"" `
        -WorkingDirectory $gameRoot -NoNewWindow -PassThru
}
finally {
    $env:PORT = $oldPort
    $env:HOST = $oldHost
}

try {
    # Wait until the server answers before opening the browser.
    $ready = $false
    for ($i = 0; $i -lt 50 -and -not $process.HasExited; $i++) {
        try {
            Invoke-WebRequest -Uri "http://127.0.0.1:$Port/health" -UseBasicParsing -TimeoutSec 1 | Out-Null
            $ready = $true
            break
        }
        catch {
            Start-Sleep -Milliseconds 200
        }
    }
    if (-not $ready) {
        throw "The TI-King server did not start on port $Port."
    }

    if ($Lan) {
        $addresses = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
            Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' }
        foreach ($address in $addresses) {
            Write-Host "Other computers can join at http://$($address.IPAddress):$Port/"
        }
    }
    Write-Host "TI-King is running at $url (Ctrl+C to stop)"
    if (-not $NoBrowser) {
        Start-Process $url
    }

    $process.WaitForExit()
    exit $process.ExitCode
}
finally {
    if (-not $process.HasExited) {
        Stop-Process -Id $process.Id -Force -Confirm:$false
    }
}
