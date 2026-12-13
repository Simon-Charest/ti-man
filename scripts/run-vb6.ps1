[CmdletBinding()]
param(
    [switch]$BuildOnly,
    [string]$Vb6 = '',
    [string]$TwinBasic = ''
)

# Builds the Visual Basic 6 version, then starts it.
#
# With Visual Basic 6.0 installed, it compiles src\TI-Man-VB6.vbp with
# VB6.EXE /make. Without it, it uses twinBASIC, a VB6-compatible compiler with
# a free community edition (https://twinbasic.com): the form is converted to
# twinBASIC's source format, imported into a .twinproj and built as a 32-bit
# program. Pass -Vb6 or -TwinBasic with the path of VB6.EXE or twinBASIC.exe
# if they are not in their usual folders. Either way the result is
# build\TI-MAN_VB6.exe.

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$project = Join-Path $projectRoot 'src\TI-Man-VB6.vbp'
$form = Join-Path $projectRoot 'src\TI-Man-VB6.frm'
$buildDirectory = Join-Path $projectRoot 'build'
$output = Join-Path $buildDirectory 'TI-MAN_VB6.exe'
$log = Join-Path $buildDirectory 'TI-MAN_VB6.log'

function Find-Tool([string]$given, [string[]]$candidates) {
    if ($given) {
        if (Test-Path -LiteralPath $given -PathType Leaf) { return $given }
        throw "Not found: $given"
    }
    return $candidates | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
}

function Write-Utf8([string]$path, [string]$text) {
    [IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding($false)))
}

function Build-WithVb6([string]$vb6Exe) {
    # VB6 /make runs without a window and reports errors only in the log file.
    Remove-Item -LiteralPath $log -ErrorAction SilentlyContinue
    $process = Start-Process -FilePath $vb6Exe -Wait -PassThru -ArgumentList '/make', "`"$project`"",
        '/outdir', "`"$buildDirectory`"", '/out', "`"$log`""
    if (Test-Path -LiteralPath $log) {
        Get-Content -LiteralPath $log | Where-Object { $_.Trim() } | ForEach-Object { Write-Host $_ }
    }
    if ($process.ExitCode -ne 0 -or -not (Test-Path -LiteralPath $output -PathType Leaf)) {
        throw "VB6 compilation failed (exit code $($process.ExitCode)); see $log."
    }
}

function Build-WithTwinBasic([string]$ide) {
    $binDirectory = Join-Path (Split-Path -Parent $ide) 'bin'
    $cli = Join-Path $binDirectory 'twinBASIC_win32.exe'
    if (-not (Test-Path -LiteralPath $cli -PathType Leaf)) {
        throw "twinBASIC's command-line tool was not found: $cli"
    }
    $work = Join-Path $buildDirectory 'twinbasic'
    $sources = Join-Path $work 'source'
    $twinproj = Join-Path $work 'TI-Man-VB6.twinproj'
    $built = Join-Path $work 'Build\TI-MAN_VB6.exe'
    if (Test-Path -LiteralPath $work) { Remove-Item -LiteralPath $work -Recurse -Force }
    New-Item -ItemType Directory -Path (Join-Path $sources 'Sources') -Force | Out-Null

    # The form's code is everything after its Attribute lines.
    $lines = [IO.File]::ReadAllLines($form, [Text.Encoding]::GetEncoding(1252))
    $last = 0
    for ($i = 0; $i -lt $lines.Count; $i++) { if ($lines[$i] -like 'Attribute VB_*') { $last = $i } }
    $code = ($lines[($last + 1)..($lines.Count - 1)] | ForEach-Object { "    $_" }) -join "`r`n"
    $designerId = '7A1C0E52-3B6D-4F7E-9C21-5D8E2B4F6A10'
    Write-Utf8 (Join-Path $sources 'Sources\frmTIMan.twin') (
        "[Description(`"`")]`r`n[FormDesignerId(`"$designerId`")]`r`n[PredeclaredId]`r`n" +
        "Class frmTIMan`r`n$code`r`nEnd Class`r`n")

    # The form design, matching the properties in TI-Man-VB6.frm.
    $design = [ordered]@{
        AlwaysShowKeyboardCues = $false; Appearance = 'vbAppear3d'; AutoRedraw = $true; BackColor = 0
        BorderStyle = 'vbFixedSingle'; Caption = 'TI-Man'; ClipControls = $true; ControlBox = $true
        DrawMode = 'vbCopyPen'; DrawStyle = 'vbSolid'; DrawWidth = 1; Enabled = $true; FillColor = 0
        FillStyle = 'vbFSTransparent'; FontBold = $true; FontItalic = $false; FontName = 'Consolas'
        FontSize = 12; FontStrikethru = $false; FontTransparent = $true; FontUnderline = $false
        ForeColor = 16777215; FormDesignerId = "{$designerId}"; HasDC = $true; Height = 600
        HelpContextID = 0; Icon = @(); KeyPreview = $true; Left = 0; LinkMode = 'vbLinkNone'
        LinkTopic = $null; MDIChild = $false; MaxButton = $false; MaxHeight = 0; MaxWidth = 0
        MinButton = $true; MinHeight = 0; MinWidth = 0; MouseIcon = @(); MousePointer = 'vbDefault'
        Moveable = $true; Name = 'frmTIMan'; NegotiateMenus = $false; OLEDropMode = 'vbOLEDropNone'
        Opacity = 100; Palette = @(); PaletteMode = 'vbPaletteModeHalftone'; Picture = @()
        PictureDpiScaling = $false; RightToLeft = $false; ScaleHeight = 600; ScaleLeft = 0
        ScaleMode = 'vbPixels'; ScaleTop = 0; ScaleWidth = 456; ShowInTaskbar = $true
        StartUpPosition = 'vbStartUpScreen'; TabFocusAutoSelect = $false; Tag = $null; Top = 0
        TopMost = $false; TransparencyKey = -1; Visible = $true; WhatsThisButton = $false
        WhatsThisHelp = $false; Width = 456; WindowState = 'vbNormal'
        _children = @([ordered]@{
            Enabled = $false; Height = 27; Index = -1; Interval = 10; Left = 0; Name = 'tmrFrame'
            Tag = $null; Top = 0; Width = 27; _className = 'Timer'; _clsid = '{33AD4F28-6699-11CF-B70C-00AA0060D393}'
        })
        _className = 'Form'; _clsid = '{33AD4F38-6699-11CF-B70C-00AA0060D393}'
    }
    Write-Utf8 (Join-Path $sources 'Sources\frmTIMan.tbform') (ConvertTo-Json @($design) -Depth 6)

    $settings = [ordered]@{
        'configuration.inherits' = 'Defaults'
        'project.appTitle' = 'TI-Man'
        'project.buildPath' = '${SourcePath}\Build\TI-MAN_VB6.exe'
        'project.buildType' = 'Standard EXE'
        'project.description' = 'TI-Man: an original maze-chase game'
        'project.exportPathIsV2' = $true
        'project.id' = '{7A1C0E52-3B6D-4F7E-9C21-5D8E2B4F6A11}'
        'project.name' = 'TIMan'
        'project.optionExplicit' = $true
        'project.references' = @(
            [ordered]@{
                hasBeenSplit = $true; id = '{F50B82D0-DCAB-43FE-9631-11959D4A4728}'; isCompilerPackage = $true
                licence = 'MIT'; name = '[COMPILER PACKAGE] WinNativeForms Package'
                path32 = '/Packages/WindowsControlsPackage'; path64 = '/Packages/WindowsControlsPackage'
                publishedDate = '09-FEB-2022'; publishedTime = '15:48:54'; publisher = 'TWINBASIC-COMPILER'
                symbolId = 'WindowsControlsPackage'; versionBuild = 0; versionMajor = 0; versionMinor = 0
                versionRevision = 31
            },
            [ordered]@{
                id = '{00020430-0000-0000-C000-000000000046}'; lcid = 0; name = 'OLE Automation'
                path32 = 'C:\Windows\SysWow64\stdole2.tlb'; path64 = 'C:\Windows\System32\stdole2.tlb'
                versionMajor = 2; versionMinor = 0
            }
        )
        'project.settingsVersion' = 1
        'project.startupObject' = 'frmTIMan'
        'project.warnings' = [ordered]@{ errors = @(); ignored = @() }
        'runtime.useUnicodeStandardLibrary' = $true
    }
    Write-Utf8 (Join-Path $sources 'Settings') (ConvertTo-Json $settings -Depth 6)

    & $cli import "$twinproj" "$sources" --overwrite | Out-Null
    if (-not (Test-Path -LiteralPath $twinproj -PathType Leaf)) {
        throw "twinBASIC could not import the converted project from $sources."
    }

    # The build switch is experimental: on a compile error the IDE stays open
    # with the errors listed instead of exiting, so give it a time limit.
    $process = Start-Process -FilePath $ide -ArgumentList "`"$twinproj`"", '--buildAndExit32' -PassThru
    if (-not $process.WaitForExit(180000)) {
        Write-Host 'twinBASIC did not finish within 3 minutes; its window should list the errors.'
    }
    if (-not (Test-Path -LiteralPath $built -PathType Leaf)) {
        throw "twinBASIC did not build $built. Open $twinproj in twinBASIC to see the errors."
    }
    Copy-Item -LiteralPath $built -Destination $output -Force
}

foreach ($file in $project, $form) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Source file not found: $file" }
}
if (-not (Test-Path -LiteralPath $buildDirectory -PathType Container)) {
    New-Item -ItemType Directory -Path $buildDirectory | Out-Null
}
Remove-Item -LiteralPath $output -ErrorAction SilentlyContinue

$vb6Exe = $null
if (-not $TwinBasic) {
    $vb6Exe = Find-Tool $Vb6 @(
        "${env:ProgramFiles(x86)}\Microsoft Visual Studio\VB98\VB6.EXE",
        "$env:ProgramFiles\Microsoft Visual Studio\VB98\VB6.EXE")
}
if ($vb6Exe) {
    Build-WithVb6 $vb6Exe
} else {
    $twinBasicExe = Find-Tool $TwinBasic @(
        "$env:LOCALAPPDATA\Programs\twinBASIC\twinBASIC.exe",
        "$env:ProgramFiles\twinBASIC\twinBASIC.exe")
    if (-not $twinBasicExe) {
        throw 'Neither VB6.EXE nor twinBASIC.exe was found. Install Visual Basic 6.0 or twinBASIC (https://twinbasic.com), or pass -Vb6 or -TwinBasic with its path.'
    }
    Build-WithTwinBasic $twinBasicExe
}
Write-Host "Built $output"

if (-not $BuildOnly) {
    Start-Process -FilePath $output
}
