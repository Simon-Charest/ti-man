[CmdletBinding()]
param(
    [string]$Xdt99Path = 'C:\xdt99',
    [string]$OutputImage = 'C:\classic99\TI-MAN.DSK',
    [string]$FiadDirectory = 'C:\classic99\DSK1',
    [string]$Classic99Exe = 'C:\classic99\classic99.exe',
    [string]$Python = 'python',
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'

$sourcePath = Join-Path $PSScriptRoot 'TI-Man.bas'
if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) {
    $sourcePath = Join-Path (Split-Path -Parent $PSScriptRoot) 'TI-Man.bas'
}
if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) {
    throw "Source listing not found beside the script or in its parent folder: $sourcePath"
}
$sourcePath = [System.IO.Path]::GetFullPath($sourcePath)
$projectRoot = Split-Path -Parent $sourcePath
$buildDirectory = Join-Path $projectRoot 'build'
$buildFiadProgram = Join-Path $buildDirectory 'TI-MAN.tfi'
$buildDiskImage = Join-Path $buildDirectory 'TI-MAN.DSK'

$classic99Path = [System.IO.Path]::GetFullPath($Classic99Exe)
if (-not (Test-Path -LiteralPath $classic99Path -PathType Leaf)) {
    throw "Classic99 executable not found: $classic99Path"
}
$classic99Directory = Split-Path -Parent $classic99Path

$outputPath = [System.IO.Path]::GetFullPath($OutputImage)
if ([System.IO.Path]::GetExtension($outputPath) -ine '.dsk') {
    throw "Output image must have a .dsk extension: $outputPath"
}
if ((Test-Path -LiteralPath $outputPath) -and
    -not (Test-Path -LiteralPath $outputPath -PathType Leaf)) {
    throw "Output image path is not a file: $outputPath"
}

$fiadDirectoryPath = [System.IO.Path]::GetFullPath($FiadDirectory)
$fiadProgramPath = Join-Path $fiadDirectoryPath 'TI-MAN'
$legacyFiadProgramPath = Join-Path $fiadDirectoryPath 'TIMAN'
if ((Test-Path -LiteralPath $fiadProgramPath) -and
    -not (Test-Path -LiteralPath $fiadProgramPath -PathType Leaf)) {
    throw "TI BASIC program path is not a file: $fiadProgramPath"
}

if ($SkipBuild) {
    if (-not (Test-Path -LiteralPath $fiadProgramPath -PathType Leaf)) {
        throw "TI BASIC program not found: $fiadProgramPath. Run without -SkipBuild to create it."
    }
}
else {
    $xbas99 = Join-Path $Xdt99Path 'xbas99.py'
    $xdm99 = Join-Path $Xdt99Path 'xdm99.py'
    if (-not (Test-Path -LiteralPath $xbas99 -PathType Leaf) -or
        -not (Test-Path -LiteralPath $xdm99 -PathType Leaf)) {
        throw "xbas99.py and xdm99.py were not found in '$Xdt99Path'. Install xdt99 and pass its folder with -Xdt99Path."
    }

    $pythonCommand = Get-Command $Python -ErrorAction Stop
    $outputDirectory = Split-Path -Parent $outputPath
    if (-not (Test-Path -LiteralPath $outputDirectory -PathType Container)) {
        New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
    }
    if (-not (Test-Path -LiteralPath $buildDirectory -PathType Container)) {
        New-Item -ItemType Directory -Path $buildDirectory -Force | Out-Null
    }
    if (-not (Test-Path -LiteralPath $fiadDirectoryPath -PathType Container)) {
        New-Item -ItemType Directory -Path $fiadDirectoryPath -Force | Out-Null
    }

    $temporaryDirectory = Join-Path ([System.IO.Path]::GetTempPath()) ("ti-man-build-" + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $temporaryDirectory | Out-Null
    $programFile = Join-Path $temporaryDirectory 'TI-MAN'
    $temporaryImage = Join-Path $temporaryDirectory 'TI-MAN.DSK'
    $temporaryFiadProgram = Join-Path $temporaryDirectory 'TI-MAN.FIAD'

    function Invoke-Xdt99 {
        param(
            [string]$ToolPath,
            [string[]]$Arguments,
            [string]$Description
        )

        & $pythonCommand.Source $ToolPath @Arguments
        if ($LASTEXITCODE -ne 0) {
            throw "$Description failed with exit code $LASTEXITCODE."
        }
    }

    try {
        Invoke-Xdt99 -ToolPath $xbas99 -Arguments @('-c', $sourcePath, '-o', $programFile) -Description 'TI BASIC compilation'
        if (-not (Test-Path -LiteralPath $programFile -PathType Leaf)) {
            throw 'xbas99 did not create the compiled TI BASIC program file.'
        }

        Invoke-Xdt99 -ToolPath $xdm99 -Arguments @($temporaryImage, '--initialize', '360') -Description 'Disk image initialization'
        Invoke-Xdt99 -ToolPath $xdm99 -Arguments @($temporaryImage, '-a', $programFile, '-n', 'TI-MAN') -Description 'Adding TI-Man to the disk image'
        Invoke-Xdt99 -ToolPath $xdm99 -Arguments @('-T', $programFile, '-t', '-f', 'PROGRAM', '-n', 'TI-MAN', '-o', $temporaryFiadProgram) -Description 'Creating the Classic99 folder-backed program'

        if ((Get-Item -LiteralPath $temporaryImage).Length -ne 360 * 256) {
            throw 'The generated disk image has an unexpected size.'
        }
        $fiadBytes = [System.IO.File]::ReadAllBytes($temporaryFiadProgram)
        if ($fiadBytes.Length -lt 8 -or
            [System.Text.Encoding]::ASCII.GetString($fiadBytes, 1, 7) -ne 'TIFILES') {
            throw 'The generated folder-backed program is missing its TIFILES header.'
        }

        $catalog = & $pythonCommand.Source $xdm99 $temporaryImage
        if ($LASTEXITCODE -ne 0) {
            throw "Disk image verification failed with exit code $LASTEXITCODE."
        }
        if (($catalog -join [Environment]::NewLine) -notmatch '(?m)^TI-MAN\s') {
            throw 'The generated disk image does not contain the TI-MAN program.'
        }

        Move-Item -LiteralPath $temporaryImage -Destination $buildDiskImage -Force
        Move-Item -LiteralPath $temporaryFiadProgram -Destination $buildFiadProgram -Force
        Write-Host "Build artifacts staged under: $buildDirectory"

        if ($outputPath -ine [System.IO.Path]::GetFullPath($buildDiskImage)) {
            Copy-Item -LiteralPath $buildDiskImage -Destination $outputPath -Force
        }
        Write-Host "Updated TI-Man disk image: $outputPath"
    }
    finally {
        if (Test-Path -LiteralPath $temporaryDirectory) {
            Remove-Item -LiteralPath $temporaryDirectory -Recurse -Force
        }
    }
}

if (-not (Test-Path -LiteralPath $buildFiadProgram -PathType Leaf)) {
    throw "Built TI BASIC program not found: $buildFiadProgram. Run without -SkipBuild to create it."
}
Copy-Item -LiteralPath $buildFiadProgram -Destination $fiadProgramPath -Force
Write-Host "Updated TI BASIC program for the DSK1 folder: $fiadProgramPath"
if (Test-Path -LiteralPath $legacyFiadProgramPath) {
    if (-not (Test-Path -LiteralPath $legacyFiadProgramPath -PathType Leaf)) {
        throw "Legacy TI BASIC program path is not a file: $legacyFiadProgramPath"
    }
    Remove-Item -LiteralPath $legacyFiadProgramPath -Force
    Write-Host "Removed legacy TI BASIC program: $legacyFiadProgramPath"
}

$classic99Process = Start-Process -FilePath $classic99Path -WorkingDirectory $classic99Directory -PassThru
$windowDeadline = (Get-Date).AddSeconds(30)
Write-Host 'Waiting for Classic99 to launch...'
while ($true) {
    $classic99Process.Refresh()
    if ($classic99Process.HasExited) {
        throw 'Classic99 exited before its window was ready.'
    }
    if ($classic99Process.MainWindowHandle -ne [IntPtr]::Zero) {
        break
    }
    if ((Get-Date) -ge $windowDeadline) {
        throw 'Timed out waiting for the Classic99 window to launch.'
    }
    Start-Sleep -Milliseconds 250
}

Write-Host "The program is available in the FIAD folder: $fiadDirectoryPath"
Write-Host "The separate disk image is at: $outputPath"
Write-Host 'When the startup screen appears, press any key, then press 1 for TI BASIC.'
Write-Host 'At the TI BASIC prompt, enter: OLD DSK1.TI-MAN'
Write-Host 'Then enter: RUN'
