[CmdletBinding()]
param(
    [string]$Xdt99Path = 'C:\xdt99',
    [string]$OutputDirectory,
    [string]$FiadDirectory = 'C:\classic99\DSK2',
    [string]$Classic99Exe = 'C:\classic99\classic99.exe',
    [string]$Python = 'python',
    [switch]$SkipBuild,
    [switch]$BuildOnly
)

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$buildDirectory = Join-Path $projectRoot 'build'
$classic99Path = [System.IO.Path]::GetFullPath($Classic99Exe)
$classic99Directory = Split-Path -Parent $classic99Path
if (-not $BuildOnly -and -not (Test-Path -LiteralPath $classic99Path -PathType Leaf)) {
    throw "Classic99 executable not found: $classic99Path"
}

if ([string]::IsNullOrWhiteSpace($OutputDirectory)) {
    $OutputDirectory = $classic99Directory
}
$outputDirectoryPath = [System.IO.Path]::GetFullPath($OutputDirectory)
$fiadDirectoryPath = [System.IO.Path]::GetFullPath($FiadDirectory)

$programs = @(
    @{
        Mode            = 'Assembly'
        Name            = 'TI-MAN_ASM'
        Source          = Join-Path $projectRoot 'src\TI-Man.asm'
        BuildImage      = Join-Path $buildDirectory 'TI-MAN_ASM.img'
        BuildDiskImage  = Join-Path $buildDirectory 'TI-MAN_ASM.DSK'
        BuildFiadProgram = Join-Path $buildDirectory 'TI-MAN_ASM.tfi'
    },
    @{
        Mode            = 'BASIC'
        Name            = 'TI-MAN_BAS'
        Source          = Join-Path $projectRoot 'src\TI-Man.bas'
        BuildImage      = $null
        BuildDiskImage  = Join-Path $buildDirectory 'TI-MAN_BAS.DSK'
        BuildFiadProgram = Join-Path $buildDirectory 'TI-MAN_BAS.tfi'
    },
    @{
        Mode            = 'Extended BASIC'
        Name            = 'TI-MAN_XB'
        Source          = Join-Path $projectRoot 'src\TI-Man.xb'
        BuildImage      = $null
        BuildDiskImage  = Join-Path $buildDirectory 'TI-MAN_XB.DSK'
        BuildFiadProgram = Join-Path $buildDirectory 'TI-MAN_XB.tfi'
    }
)

foreach ($program in $programs) {
    if (-not (Test-Path -LiteralPath $program.Source -PathType Leaf)) {
        throw "Source file not found: $($program.Source)"
    }

    $fiadProgramPath = Join-Path $fiadDirectoryPath $program.Name
    if ((Test-Path -LiteralPath $fiadProgramPath) -and
        -not (Test-Path -LiteralPath $fiadProgramPath -PathType Leaf)) {
        throw "Program path is not a file: $fiadProgramPath"
    }

    $outputDiskImage = Join-Path $outputDirectoryPath ($program.Name + '.DSK')
    if ((Test-Path -LiteralPath $outputDiskImage) -and
        -not (Test-Path -LiteralPath $outputDiskImage -PathType Leaf)) {
        throw "Output disk image path is not a file: $outputDiskImage"
    }

    $legacyDiskImages = @(
        (Join-Path $outputDirectoryPath 'TI-MAN.DSK'),
        (Join-Path $outputDirectoryPath 'TI-MAN-RT.DSK'),
        (Join-Path $buildDirectory 'TI-MAN.DSK'),
        (Join-Path $buildDirectory 'TI-MAN-RT.DSK')
    )
    if (@($legacyDiskImages | Where-Object {
        $outputDiskImage -ieq [System.IO.Path]::GetFullPath($_)
    }).Count -gt 0) {
        throw "The output path would replace a legacy TI-Man disk image: $outputDiskImage"
    }

    if ($SkipBuild) {
        $requiredArtifacts = @($program.BuildDiskImage, $program.BuildFiadProgram)
        if ($program.Mode -eq 'Assembly') {
            $requiredArtifacts += $program.BuildImage
        }
        foreach ($artifact in $requiredArtifacts) {
            if (-not (Test-Path -LiteralPath $artifact -PathType Leaf)) {
                throw "Build artifact not found: $artifact. Run without -SkipBuild first."
            }
        }
    }
}

if (-not $SkipBuild) {
    $xdtAssembler = Join-Path $Xdt99Path 'xas99.py'
    $xdtBasic = Join-Path $Xdt99Path 'xbas99.py'
    $xdtDisk = Join-Path $Xdt99Path 'xdm99.py'
    $xdt99Library = Join-Path $Xdt99Path 'lib'
    if (-not (Test-Path -LiteralPath $xdtAssembler -PathType Leaf) -or
        -not (Test-Path -LiteralPath $xdt99Library -PathType Container)) {
        throw "xas99.py and the xdt99 lib folder were not found in '$Xdt99Path'."
    }
    if (-not (Test-Path -LiteralPath $xdtBasic -PathType Leaf)) {
        throw "xbas99.py was not found in '$Xdt99Path'."
    }
    if (-not (Test-Path -LiteralPath $xdtDisk -PathType Leaf)) {
        throw "xdm99.py was not found in '$Xdt99Path'."
    }
    $script:PythonCommand = Get-Command $Python -ErrorAction Stop
}

foreach ($directory in @($buildDirectory, $outputDirectoryPath, $fiadDirectoryPath)) {
    if (-not (Test-Path -LiteralPath $directory -PathType Container)) {
        New-Item -ItemType Directory -Path $directory -Force | Out-Null
    }
}

function Invoke-Xdt99 {
    param(
        [string]$ToolPath,
        [string[]]$Arguments,
        [string]$Description
    )

    & $script:PythonCommand.Source $ToolPath @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Description failed with exit code $LASTEXITCODE."
    }
}

if (-not $SkipBuild) {
    $temporaryDirectory = Join-Path ([System.IO.Path]::GetTempPath()) ("ti-man-build-" + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $temporaryDirectory | Out-Null
    try {
        foreach ($program in $programs) {
            $temporaryProgram = Join-Path $temporaryDirectory $program.Name
            $temporaryDiskImage = Join-Path $temporaryDirectory ($program.Name + '.DSK')
            $temporaryFiadProgram = Join-Path $temporaryDirectory ($program.Name + '.tfi')
            $temporaryEAImage = Join-Path $temporaryDirectory ($program.Name + '.img')

            if ($program.Mode -eq 'Assembly') {
                Invoke-Xdt99 -ToolPath $xdtAssembler -Arguments @(
                    '-R', '-i', $program.Source, '-I', $xdt99Library,
                    '-o', $temporaryEAImage
                ) -Description 'TMS9900 assembly'
                if (-not (Test-Path -LiteralPath $temporaryEAImage -PathType Leaf)) {
                    throw 'xas99 did not create the E/A Option 5 image.'
                }

                Invoke-Xdt99 -ToolPath $xdtDisk -Arguments @(
                    '-T', $temporaryEAImage, '-t', '-f', 'PROGRAM',
                    '-n', $program.Name, '-o', $temporaryFiadProgram
                ) -Description 'Assembly FIAD conversion'
                Invoke-Xdt99 -ToolPath $xdtDisk -Arguments @(
                    '-X', 'sssd', $temporaryDiskImage
                ) -Description 'Assembly disk image initialization'
                Invoke-Xdt99 -ToolPath $xdtDisk -Arguments @(
                    $temporaryDiskImage, '-a', $temporaryEAImage, '-n', $program.Name
                ) -Description 'Adding the assembly image to the disk image'
            }
            else {
                Invoke-Xdt99 -ToolPath $xdtBasic -Arguments @(
                    '-c', $program.Source, '-o', $temporaryProgram
                ) -Description "$($program.Mode) compilation"
                if (-not (Test-Path -LiteralPath $temporaryProgram -PathType Leaf)) {
                    throw "xbas99 did not create the compiled $($program.Mode) program."
                }

                Invoke-Xdt99 -ToolPath $xdtDisk -Arguments @(
                    $temporaryDiskImage, '--initialize', '360'
                ) -Description "$($program.Mode) disk image initialization"
                Invoke-Xdt99 -ToolPath $xdtDisk -Arguments @(
                    $temporaryDiskImage, '-a', $temporaryProgram, '-n', $program.Name
                ) -Description "Adding the $($program.Mode) program to the disk image"
                Invoke-Xdt99 -ToolPath $xdtDisk -Arguments @(
                    '-T', $temporaryProgram, '-t', '-f', 'PROGRAM',
                    '-n', $program.Name, '-o', $temporaryFiadProgram
                ) -Description "$($program.Mode) FIAD conversion"
            }

            if ((Get-Item -LiteralPath $temporaryDiskImage).Length -ne 360 * 256) {
                throw "The generated $($program.Name) disk image has an unexpected size."
            }
            $fiadBytes = [System.IO.File]::ReadAllBytes($temporaryFiadProgram)
            if ($fiadBytes.Length -lt 8 -or
                [System.Text.Encoding]::ASCII.GetString($fiadBytes, 1, 7) -ne 'TIFILES') {
                throw "The generated $($program.Name) program is missing its TIFILES header."
            }

            $catalog = & $script:PythonCommand.Source $xdtDisk $temporaryDiskImage
            if ($LASTEXITCODE -ne 0) {
                throw "Disk image verification for $($program.Name) failed with exit code $LASTEXITCODE."
            }
            if (($catalog -join [Environment]::NewLine) -notmatch ('(?m)^' + [regex]::Escape($program.Name) + '\s')) {
                throw "The generated disk image does not contain $($program.Name)."
            }

            if ($program.Mode -eq 'Assembly') {
                Move-Item -LiteralPath $temporaryEAImage -Destination $program.BuildImage -Force
            }
            Move-Item -LiteralPath $temporaryDiskImage -Destination $program.BuildDiskImage -Force
            Move-Item -LiteralPath $temporaryFiadProgram -Destination $program.BuildFiadProgram -Force
        }
    }
    finally {
        if (Test-Path -LiteralPath $temporaryDirectory) {
            Remove-Item -LiteralPath $temporaryDirectory -Recurse -Force
        }
    }
}

foreach ($program in $programs) {
    $fiadProgramPath = Join-Path $fiadDirectoryPath $program.Name
    Copy-Item -LiteralPath $program.BuildFiadProgram -Destination $fiadProgramPath -Force

    $outputDiskImage = Join-Path $outputDirectoryPath ($program.Name + '.DSK')
    if ($outputDiskImage -ine [System.IO.Path]::GetFullPath($program.BuildDiskImage)) {
        Copy-Item -LiteralPath $program.BuildDiskImage -Destination $outputDiskImage -Force
    }
}

if ($BuildOnly) {
    return
}

$classic99Process = Start-Process -FilePath $classic99Path -WorkingDirectory $classic99Directory -PassThru
$windowDeadline = (Get-Date).AddSeconds(30)
while ($true) {
    $classic99Process.Refresh()
    if ($classic99Process.HasExited) {
        throw 'Classic99 exited before its window was ready.'
    }
    if ($classic99Process.MainWindowHandle -ne [IntPtr]::Zero) {
        break
    }
    if ((Get-Date) -ge $windowDeadline) {
        throw 'Timed out waiting for Classic99 to launch.'
    }
    Start-Sleep -Milliseconds 250
}
