[CmdletBinding()]
param(
    [switch]$BuildOnly
)

# Builds the Java version into a runnable jar with the JDK's javac and jar
# tools, then starts it. Needs a JDK, version 11 or later.

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$source = Join-Path $projectRoot 'src\TI-Man.java'
$buildDirectory = Join-Path $projectRoot 'build'
$classes = Join-Path $buildDirectory 'java-classes'
$output = Join-Path $buildDirectory 'TI-MAN_JAVA.jar'

# Find the JDK: JAVA_HOME first, then the java.home of the java on the PATH.
$javaHome = $env:JAVA_HOME
if (-not $javaHome -or -not (Test-Path -LiteralPath (Join-Path $javaHome 'bin\javac.exe'))) {
    if (-not (Get-Command java -ErrorAction SilentlyContinue)) {
        throw 'Java was not found. Install a JDK, version 11 or later.'
    }
    # java prints its settings on stderr, which Windows PowerShell would treat as an error.
    $ErrorActionPreference = 'Continue'
    $settings = & java -XshowSettings:properties -version 2>&1 | ForEach-Object { "$_" }
    $ErrorActionPreference = 'Stop'
    $line = $settings | Where-Object { $_ -match '^\s*java\.home\s*=' } | Select-Object -First 1
    $javaHome = ($line -replace '^\s*java\.home\s*=\s*', '').Trim()
}
$javac = Join-Path $javaHome 'bin\javac.exe'
$jar = Join-Path $javaHome 'bin\jar.exe'
$javaw = Join-Path $javaHome 'bin\javaw.exe'
foreach ($tool in $javac, $jar) {
    if (-not (Test-Path -LiteralPath $tool -PathType Leaf)) {
        throw "JDK tool not found: $tool (a JRE alone cannot build the game)."
    }
}
if (-not (Test-Path -LiteralPath $source -PathType Leaf)) {
    throw "Source file not found: $source"
}

if (Test-Path -LiteralPath $classes) {
    Remove-Item -LiteralPath $classes -Recurse -Force
}
New-Item -ItemType Directory -Path $classes -Force | Out-Null

& $javac -encoding UTF-8 -Xlint:all -Werror -d $classes $source
if ($LASTEXITCODE -ne 0) {
    throw "Java compilation failed with exit code $LASTEXITCODE."
}
& $jar --create --file $output --main-class TIMan -C $classes .
if ($LASTEXITCODE -ne 0) {
    throw "Creating the jar failed with exit code $LASTEXITCODE."
}
Remove-Item -LiteralPath $classes -Recurse -Force
Write-Host "Built $output"

if (-not $BuildOnly) {
    Start-Process -FilePath $javaw -ArgumentList '-jar', "`"$output`""
}
