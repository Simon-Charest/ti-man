VERSION 5.00
Begin VB.Form frmTIMan
   AutoRedraw      =   -1  'True
   BackColor       =   &H00000000&
   BorderStyle     =   1  'Fixed Single
   Caption         =   "TI-Man"
   ClientHeight    =   9000
   ClientLeft      =   45
   ClientTop       =   390
   ClientWidth     =   6840
   KeyPreview      =   -1  'True
   MaxButton       =   0   'False
   ScaleHeight     =   600
   ScaleMode       =   3  'Pixel
   ScaleWidth      =   456
   StartUpPosition =   2  'CenterScreen
   Begin VB.Timer tmrFrame
      Enabled         =   0   'False
      Interval        =   10
      Left            =   0
      Top             =   0
   End
End
Attribute VB_Name = "frmTIMan"
Attribute VB_GlobalNameSpace = False
Attribute VB_Creatable = False
Attribute VB_PredeclaredId = True
Attribute VB_Exposed = False
' ********************************************************
' TI-Man: Pac-Man Clone for TI-99/4A (Visual Basic 6 version)
' ********************************************************
'
' A Visual Basic 6 port of the TI-99/4A game. It uses the same 22-by-17 maze,
' ghost rules, 8x8 patterns, TMS9918A colours and TMS9919-style sound effects
' as the other versions, and glides the player and ghosts between tiles. The
' maze is kept in an off-screen GDI bitmap and copied to the form with BitBlt
' each frame; sound is a two-voice square-wave synthesizer fed to winmm's waveOut
' from the frame timer. Build with scripts\run-vb6.ps1 (needs VB6.EXE).
'
' Keys: W A S D or arrow keys move, N new game, Q or Esc quit.

Option Explicit

' --- Windows API ---

Private Type RECT
    Left As Long
    Top As Long
    Right As Long
    Bottom As Long
End Type

Private Type WAVEFORMATEX
    wFormatTag As Integer
    nChannels As Integer
    nSamplesPerSec As Long
    nAvgBytesPerSec As Long
    nBlockAlign As Integer
    wBitsPerSample As Integer
    cbSize As Integer
End Type

Private Type WAVEHDR
    lpData As Long
    dwBufferLength As Long
    dwBytesRecorded As Long
    dwUser As Long
    dwFlags As Long
    dwLoops As Long
    lpNext As Long
    Reserved As Long
End Type

Private Type JOYINFOEX
    dwSize As Long
    dwFlags As Long
    dwXpos As Long
    dwYpos As Long
    dwZpos As Long
    dwRpos As Long
    dwUpos As Long
    dwVpos As Long
    dwButtons As Long
    dwButtonNumber As Long
    dwPOV As Long
    dwReserved1 As Long
    dwReserved2 As Long
End Type

Private Declare Function SetProcessDPIAware Lib "user32" () As Long
Private Declare Function GetDC Lib "user32" (ByVal hWnd As Long) As Long
Private Declare Function GetWindowRect Lib "user32" (ByVal hWnd As Long, lpRect As RECT) As Long
Private Declare Function GetClientRect Lib "user32" (ByVal hWnd As Long, lpRect As RECT) As Long
Private Declare Function SetWindowPos Lib "user32" (ByVal hWnd As Long, ByVal hWndInsertAfter As Long, _
    ByVal x As Long, ByVal y As Long, ByVal cx As Long, ByVal cy As Long, ByVal wFlags As Long) As Long
Private Declare Function GetSystemMetrics Lib "user32" (ByVal nIndex As Long) As Long
Private Declare Function ReleaseDC Lib "user32" (ByVal hWnd As Long, ByVal hDC As Long) As Long
Private Declare Function GetDeviceCaps Lib "gdi32" (ByVal hDC As Long, ByVal nIndex As Long) As Long
Private Declare Function CreateCompatibleDC Lib "gdi32" (ByVal hDC As Long) As Long
Private Declare Function CreateCompatibleBitmap Lib "gdi32" (ByVal hDC As Long, ByVal nWidth As Long, _
    ByVal nHeight As Long) As Long
Private Declare Function CreateSolidBrush Lib "gdi32" (ByVal crColor As Long) As Long
Private Declare Function SelectObject Lib "gdi32" (ByVal hDC As Long, ByVal hObject As Long) As Long
Private Declare Function DeleteObject Lib "gdi32" (ByVal hObject As Long) As Long
Private Declare Function DeleteDC Lib "gdi32" (ByVal hDC As Long) As Long
Private Declare Function PatBlt Lib "gdi32" (ByVal hDC As Long, ByVal x As Long, ByVal y As Long, _
    ByVal nWidth As Long, ByVal nHeight As Long, ByVal dwRop As Long) As Long
Private Declare Function BitBlt Lib "gdi32" (ByVal hDestDC As Long, ByVal x As Long, ByVal y As Long, _
    ByVal nWidth As Long, ByVal nHeight As Long, ByVal hSrcDC As Long, ByVal xSrc As Long, _
    ByVal ySrc As Long, ByVal dwRop As Long) As Long
Private Declare Function timeGetTime Lib "winmm" () As Long
Private Declare Function joyGetPosEx Lib "winmm" (ByVal uJoyID As Long, pji As JOYINFOEX) As Long
Private Declare Function waveOutOpen Lib "winmm" (lphWaveOut As Long, ByVal uDeviceID As Long, _
    lpFormat As WAVEFORMATEX, ByVal dwCallback As Long, ByVal dwInstance As Long, ByVal dwFlags As Long) As Long
Private Declare Function waveOutPrepareHeader Lib "winmm" (ByVal hWaveOut As Long, lpWaveOutHdr As WAVEHDR, _
    ByVal uSize As Long) As Long
Private Declare Function waveOutUnprepareHeader Lib "winmm" (ByVal hWaveOut As Long, lpWaveOutHdr As WAVEHDR, _
    ByVal uSize As Long) As Long
Private Declare Function waveOutWrite Lib "winmm" (ByVal hWaveOut As Long, lpWaveOutHdr As WAVEHDR, _
    ByVal uSize As Long) As Long
Private Declare Function waveOutReset Lib "winmm" (ByVal hWaveOut As Long) As Long
Private Declare Function waveOutClose Lib "winmm" (ByVal hWaveOut As Long) As Long
Private Declare Function GlobalAlloc Lib "kernel32" (ByVal wFlags As Long, ByVal dwBytes As Long) As Long
Private Declare Function GlobalFree Lib "kernel32" (ByVal hMem As Long) As Long
Private Declare Sub CopyMemory Lib "kernel32" Alias "RtlMoveMemory" (Destination As Any, Source As Any, _
    ByVal Length As Long)

Private Const SRCCOPY As Long = &HCC0020
Private Const PATCOPY As Long = &HF00021
Private Const LOGPIXELSY As Long = 90
Private Const GPTR As Long = &H40
Private Const WHDR_DONE As Long = 1

' --- Maze and rules ---

Private Const ROWS As Long = 22, COLS As Long = 17
Private Const EMPTY_CELL As Long = 0, WALL_CELL As Long = 1, DOT_CELL As Long = 2
Private Const POWER_CELL As Long = 3, GATE_CELL As Long = 4
Private Const STEP_MS As Long = 140, FRIGHT_STEPS As Long = 40, FLASH_STEPS As Long = 10
Private Const PH_READY As Long = 0, PH_PLAYING As Long = 1, PH_DYING As Long = 2
Private Const PH_CLEARED As Long = 3, PH_GAME_OVER As Long = 4
Private Const ST_PEN As Long = 0, ST_EXITING As Long = 1, ST_ACTIVE As Long = 2

' TMS9918A colours used by the game.
Private Const C_BLACK As Long = 1, C_DARK_BLUE As Long = 4, C_LIGHT_BLUE As Long = 5, C_CYAN As Long = 7
Private Const C_LIGHT_RED As Long = 9, C_DARK_YELLOW As Long = 10, C_LIGHT_YELLOW As Long = 11
Private Const C_MAGENTA As Long = 13, C_WHITE As Long = 15

' Pattern numbers; the player's are P_PLAYER + 0 (closed) to 4 (open, facing up/right/down/left).
Private Const P_WALL As Long = 0, P_DOT As Long = 1, P_POWER As Long = 2, P_GATE As Long = 3
Private Const P_PLAYER As Long = 4, P_GHOST As Long = 9, P_SCARED As Long = 10

Private mazeLines(21) As String
Private pal(15) As Long
Private pat(10, 7) As Long
Private DR(4) As Long, DC(4) As Long, TIE_ORDER(3) As Long, PHASE_STEPS(6) As Long

' Each TI pixel is a PX-by-PX block: 3 at 100% display scaling.
Private PX As Long, TILE As Long, BOARD_X As Long, BOARD_Y As Long

' --- Sound tables: a priority, then (divider, ticks) pairs. Frequency = 111861 / divider. ---

Private Const TICK_MS As Long = 8
Private Const RATE As Long = 22050
Private Const CLOCK As Double = 111861#
Private Const BUF_SAMPLES As Long = 1024
Private Const SIREN_OFF As Long = 0, SIREN_NORMAL As Long = 1, SIREN_FRIGHT As Long = 2

Private fxChomp1 As Variant, fxChomp2 As Variant, fxPowerUp As Variant, fxEaten As Variant
Private fxDeath As Variant, fxStart As Variant, fxClear As Variant, fxGameOver As Variant

' --- Game state. Actor 0 is the player; actors 1-4 are the ghosts. ---

Private map(21, 16) As Long
Private aR(4) As Long, aC(4) As Long, aDir(4) As Long
Private aFromR(4) As Single, aFromC(4) As Single, aMoveStart(4) As Long, aMoveMs(4) As Long
Private gColour(4) As Long, gCornerR(4) As Long, gCornerC(4) As Long, gState(4) As Long
Private gFright(4) As Boolean, gRelease(4) As Long, gPrevR(4) As Long, gPrevC(4) As Long

Private score As Long, highScore As Long, highScoreDirty As Boolean, highScorePath As String
Private lives As Long, remaining As Long
Private startR As Long, startC As Long, spawnR As Long, spawnC As Long
Private wantDir As Long, face As Long, stepCount As Long, frightLeft As Long, eatCount As Long
Private modeIndex As Long, modeLeft As Long
Private chompToggle As Boolean, joyFireWasDown As Boolean
Private gamePhase As Long, phaseUntil As Long, nextStep As Long
Private t0 As Long, mazeWallColour As Long, joyDevice As Long, joyNextScan As Long

' The maze bitmap and one brush per palette colour.
Private mazeDC As Long, mazeBitmap As Long, mazeOldBitmap As Long
Private brushes(15) As Long

' --- Sound state ---

Private hWave As Long
Private hdrs(3) As WAVEHDR
Private samples(BUF_SAMPLES - 1) As Integer
Private fx As Variant, fxIndex As Long, fxLeft As Long, fxPriority As Long, fxFreq As Double
Private siren As Long, sirenPhase As Long, sirenFreq As Double
Private phase1 As Double, phase2 As Double, sampleInTick As Long

' ======================================================================
' Start-up and shutdown
' ======================================================================

Private Sub Form_Initialize()
    ' Draw at the display's real resolution so the 8x8 patterns stay sharp.
    On Error Resume Next
    SetProcessDPIAware
End Sub

Private Sub Form_Load()
    Dim hDC As Long, dpi As Long, i As Long, w As Long, h As Long
    Dim outer As RECT, inner As RECT

    hDC = GetDC(0)
    dpi = GetDeviceCaps(hDC, LOGPIXELSY)
    ReleaseDC 0, hDC
    If dpi <= 0 Then dpi = 96
    PX = (3 * dpi + 48) \ 96
    If PX < 1 Then PX = 1
    TILE = 8 * PX
    BOARD_X = TILE
    BOARD_Y = 2 * TILE

    InitData

    ' Size the client area in pixels: add the border and title bar that
    ' Windows reports, then centre the window on the primary screen.
    w = (COLS + 2) * TILE
    h = (ROWS + 3) * TILE
    GetWindowRect Me.hWnd, outer
    GetClientRect Me.hWnd, inner
    w = w + (outer.Right - outer.Left) - inner.Right
    h = h + (outer.Bottom - outer.Top) - inner.Bottom
    SetWindowPos Me.hWnd, 0, (GetSystemMetrics(0) - w) \ 2, (GetSystemMetrics(1) - h) \ 2, w, h, &H14
    Me.FontName = "Consolas"
    Me.FontBold = True

    ' An off-screen bitmap for the maze, and a brush for each colour.
    mazeDC = CreateCompatibleDC(Me.hDC)
    mazeBitmap = CreateCompatibleBitmap(Me.hDC, COLS * TILE, ROWS * TILE)
    mazeOldBitmap = SelectObject(mazeDC, mazeBitmap)
    For i = 0 To 15
        brushes(i) = CreateSolidBrush(pal(i))
    Next

    For i = 1 To 4
        gState(i) = ST_PEN
    Next
    gColour(1) = C_LIGHT_RED: gCornerR(1) = 0: gCornerC(1) = 16
    gColour(2) = C_MAGENTA: gCornerR(2) = 0: gCornerC(2) = 0
    gColour(3) = C_CYAN: gCornerR(3) = 21: gCornerC(3) = 16
    gColour(4) = C_DARK_YELLOW: gCornerR(4) = 21: gCornerC(4) = 0

    Randomize
    t0 = timeGetTime()
    joyDevice = -1
    ' data\high_score.txt in the project folder, shared by all PC versions.
    ' App.Path is build\ for the exe and src\ in the IDE.
    highScorePath = App.Path & "\..\data\high_score.txt"
    LoadHighScore
    OpenSound
    NewGame
    tmrFrame.Enabled = True
End Sub

Private Sub Form_Unload(Cancel As Integer)
    Dim i As Long
    tmrFrame.Enabled = False
    SaveHighScore
    CloseSound
    SelectObject mazeDC, mazeOldBitmap
    DeleteObject mazeBitmap
    DeleteDC mazeDC
    For i = 0 To 15
        DeleteObject brushes(i)
    Next
End Sub

Private Sub SetPattern(ByVal index As Long, bytes As Variant)
    Dim y As Long
    For y = 0 To 7
        pat(index, y) = bytes(y)
    Next
End Sub

Private Sub InitData()
    mazeLines(0) = "#################"
    mazeLines(1) = "#.......#.......#"
    mazeLines(2) = "#o##.##.#.##.##o#"
    mazeLines(3) = "#.##.##.#.##.##.#"
    mazeLines(4) = "#...............#"
    mazeLines(5) = "#.##.#.###.#.##.#"
    mazeLines(6) = "#....#..#..#....#"
    mazeLines(7) = "####.## # ##.####"
    mazeLines(8) = "   #.#     #.#   "
    mazeLines(9) = "####.# #-# #.####"
    mazeLines(10) = "    .  #G#  .    "
    mazeLines(11) = "####.# ### #.####"
    mazeLines(12) = "   #.#     #.#   "
    mazeLines(13) = "####.# ### #.####"
    mazeLines(14) = "#.......#.......#"
    mazeLines(15) = "#.##.##.#.##.##.#"
    mazeLines(16) = "#o.#....T....#.o#"
    mazeLines(17) = "##.#.#.###.#.#.##"
    mazeLines(18) = "#....#..#..#....#"
    mazeLines(19) = "#.#####.#.#####.#"
    mazeLines(20) = "#...............#"
    mazeLines(21) = "#################"

    ' Up, right, down, left; ghosts break ties in up/left/down/right order.
    DR(0) = 0: DR(1) = -1: DR(2) = 0: DR(3) = 1: DR(4) = 0
    DC(0) = 0: DC(1) = 0: DC(2) = 1: DC(3) = 0: DC(4) = -1
    TIE_ORDER(0) = 1: TIE_ORDER(1) = 4: TIE_ORDER(2) = 3: TIE_ORDER(3) = 2
    ' Scatter/chase phase lengths in steps; even phases scatter, then chase forever.
    PHASE_STEPS(0) = 20: PHASE_STEPS(1) = 60: PHASE_STEPS(2) = 20: PHASE_STEPS(3) = 60
    PHASE_STEPS(4) = 15: PHASE_STEPS(5) = 60: PHASE_STEPS(6) = 15

    pal(0) = RGB(0, 0, 0): pal(1) = RGB(0, 0, 0): pal(2) = RGB(&H21, &HC8, &H42)
    pal(3) = RGB(&H5E, &HDC, &H78): pal(4) = RGB(&H54, &H55, &HED): pal(5) = RGB(&H7D, &H76, &HFC)
    pal(6) = RGB(&HD4, &H52, &H4D): pal(7) = RGB(&H42, &HEB, &HF5): pal(8) = RGB(&HFC, &H55, &H54)
    pal(9) = RGB(&HFF, &H79, &H78): pal(10) = RGB(&HD4, &HC1, &H54): pal(11) = RGB(&HE6, &HCE, &H80)
    pal(12) = RGB(&H21, &HB0, &H3B): pal(13) = RGB(&HC9, &H5B, &HBA): pal(14) = RGB(&HCC, &HCC, &HCC)
    pal(15) = RGB(&HFF, &HFF, &HFF)

    SetPattern P_WALL, Array(&HFF, &HFF, &HFF, &HFF, &HFF, &HFF, &HFF, &HFF)
    SetPattern P_DOT, Array(0, 0, 0, &H18, &H18, 0, 0, 0)
    SetPattern P_POWER, Array(0, &H3C, &H7E, &H7E, &H7E, &H7E, &H3C, 0)
    SetPattern P_GATE, Array(0, 0, 0, &HFF, &HFF, 0, 0, 0)
    SetPattern P_PLAYER + 0, Array(&H3C, &H7E, &HFF, &HFF, &HFF, &HFF, &H7E, &H3C)
    SetPattern P_PLAYER + 1, Array(0, &H62, &HE3, &HF7, &HDF, &HFF, &H7E, &H3C)
    SetPattern P_PLAYER + 2, Array(&H3C, &H7E, &HEE, &HF8, &HF0, &HF8, &H7E, &H3C)
    SetPattern P_PLAYER + 3, Array(&H3C, &H7E, &HFF, &HDF, &HF7, &HE3, &H62, 0)
    SetPattern P_PLAYER + 4, Array(&H3C, &H7E, &H77, &H1F, &HF, &H1F, &H7E, &H3C)
    SetPattern P_GHOST, Array(&H3C, &H7E, &HDB, &HFF, &HFF, &HFF, &HFF, &HFF)
    SetPattern P_SCARED, Array(&H3C, &H7E, &HFF, &HDB, &HFF, &HA5, &HDB, &HFF)

    fxChomp1 = Array(1, 215, 2, 256, 2, 304, 2, 362, 2, 430, 2)
    fxChomp2 = Array(1, 430, 2, 362, 2, 304, 2, 256, 2, 215, 2)
    fxPowerUp = Array(2, 285, 6, 214, 6, 170, 6, 143, 6, 107, 10)
    fxEaten = Array(3, 508, 1, 443, 1, 385, 1, 335, 1, 292, 1, 254, 1, 221, 1, 193, 1, _
        168, 1, 146, 1, 127, 1, 111, 1, 96, 1, 84, 1, 73, 1, 64, 1, 64, 8)
    fxDeath = Array(4, _
        124, 2, 133, 2, 143, 2, 154, 2, 165, 2, 178, 2, _
        141, 2, 152, 2, 163, 2, 175, 2, 188, 2, 202, 2, _
        160, 2, 172, 2, 185, 2, 199, 2, 213, 2, 229, 2, _
        182, 2, 196, 2, 210, 2, 226, 2, 243, 2, 261, 2, _
        207, 2, 223, 2, 239, 2, 257, 2, 276, 2, 296, 2, _
        236, 2, 253, 2, 272, 2, 292, 2, 313, 2, 336, 2, _
        268, 2, 287, 2, 309, 2, 331, 2, 356, 2, 382, 2, _
        304, 2, 327, 2, 351, 2, 377, 2, 405, 2, 434, 2, _
        0, 10, 621, 10, 0, 6, 746, 16)
    fxStart = Array(4, 214, 18, 170, 18, 143, 18, 107, 36, 0, 4, 143, 18, 127, 18, 113, 18, 107, 54)
    fxClear = Array(4, 170, 14, 143, 14, 107, 14, 85, 14, 107, 60)
    fxGameOver = Array(4, 427, 38, 570, 38, 854, 88)
End Sub

' ======================================================================
' Helpers
' ======================================================================

Private Function NowMs() As Long
    NowMs = timeGetTime() - t0
End Function

Private Function DurationMs(effect As Variant) As Long
    Dim i As Long, ticks As Long
    For i = 2 To UBound(effect) Step 2
        ticks = ticks + effect(i)
    Next
    DurationMs = ticks * TICK_MS
End Function

Private Function ReverseDir(ByVal d As Long) As Long
    If d = 0 Then ReverseDir = 0 Else ReverseDir = ((d + 1) Mod 4) + 1
End Function

Private Function WrapCol(ByVal c As Long) As Long
    If c < 0 Then
        WrapCol = COLS - 1
    ElseIf c >= COLS Then
        WrapCol = 0
    Else
        WrapCol = c
    End If
End Function

Private Sub Place(ByVal i As Long, ByVal r As Long, ByVal c As Long)
    aR(i) = r: aC(i) = c: aFromR(i) = r: aFromC(i) = c: aMoveStart(i) = 0: aMoveMs(i) = 1
End Sub

Private Sub MoveTo(ByVal i As Long, ByVal r As Long, ByVal c As Long, ByVal t As Long, ByVal ms As Long)
    aFromR(i) = aR(i): aFromC(i) = aC(i)
    If Abs(c - aC(i)) > 1 Then aFromC(i) = c ' The tunnel wraps without gliding across the screen.
    aR(i) = r: aC(i) = c: aMoveStart(i) = t: aMoveMs(i) = ms
End Sub

Private Function Progress(ByVal i As Long, ByVal t As Long) As Single
    Dim p As Single
    p = (t - aMoveStart(i)) / aMoveMs(i)
    If p < 0 Then p = 0
    If p > 1 Then p = 1
    Progress = p
End Function

Private Function PosX(ByVal i As Long, ByVal t As Long) As Single
    PosX = aFromC(i) + (aC(i) - aFromC(i)) * Progress(i, t)
End Function

Private Function PosY(ByVal i As Long, ByVal t As Long) As Single
    PosY = aFromR(i) + (aR(i) - aFromR(i)) * Progress(i, t)
End Function

' ======================================================================
' Setup
' ======================================================================

Private Sub NewGame()
    score = 0
    lives = 3
    LoadMaze
    ResetActors
    StartReady fxStart
End Sub

Private Sub LoadMaze()
    Dim r As Long, c As Long, ch As String, cell As Long
    remaining = 0
    For r = 0 To ROWS - 1
        For c = 0 To COLS - 1
            ch = Mid$(mazeLines(r), c + 1, 1)
            cell = EMPTY_CELL
            Select Case ch
                Case "#": cell = WALL_CELL
                Case ".": cell = DOT_CELL
                Case "o": cell = POWER_CELL
                Case "-": cell = GATE_CELL
                Case "T": startR = r: startC = c
                Case "G": spawnR = r: spawnC = c
            End Select
            If cell = DOT_CELL Or cell = POWER_CELL Then remaining = remaining + 1
            map(r, c) = cell
        Next
    Next
    DrawMaze C_LIGHT_BLUE
End Sub

Private Sub ResetActors()
    Dim i As Long
    Place 0, startR, startC
    aDir(0) = 0
    wantDir = 0
    face = 2
    stepCount = 0
    frightLeft = 0
    eatCount = 0
    modeIndex = 0
    modeLeft = PHASE_STEPS(0)
    For i = 1 To 4
        Place i, spawnR, spawnC
        gPrevR(i) = spawnR: gPrevC(i) = spawnC
        aDir(i) = 1
        gState(i) = ST_PEN
        gFright(i) = False
        gRelease(i) = (i - 1) * 8
    Next
End Sub

Private Sub StartReady(jingle As Variant)
    Dim ms As Long
    gamePhase = PH_READY
    SoundSilence
    ms = 1200
    If IsArray(jingle) Then
        SoundPlay jingle
        ms = DurationMs(jingle) + 150
    End If
    phaseUntil = NowMs() + ms
End Sub

' ======================================================================
' Main loop
' ======================================================================

Private Sub tmrFrame_Timer()
    Dim t As Long, n As Long, joy As Long, fire As Boolean

    PumpSound
    t = NowMs()
    joy = ReadJoystick(fire)
    If joy <> 0 Then wantDir = joy
    If fire And Not joyFireWasDown And gamePhase = PH_GAME_OVER Then NewGame
    joyFireWasDown = fire

    Select Case gamePhase
        Case PH_READY
            If t >= phaseUntil Then
                gamePhase = PH_PLAYING
                nextStep = t
                SoundSetSiren SIREN_NORMAL
            End If
        Case PH_PLAYING
            ' Catch up at most a few steps if the window was busy.
            n = 0
            Do While n < 3 And gamePhase = PH_PLAYING And t >= nextStep
                nextStep = nextStep + STEP_MS
                DoStep nextStep - STEP_MS
                n = n + 1
            Loop
            If t >= nextStep Then nextStep = t + STEP_MS
        Case PH_DYING
            If t >= phaseUntil Then
                lives = lives - 1
                If lives <= 0 Then
                    gamePhase = PH_GAME_OVER
                    SoundSilence
                    SoundPlay fxGameOver
                    SaveHighScore
                Else
                    ResetActors
                    StartReady Null
                End If
            End If
        Case PH_CLEARED
            If t >= phaseUntil Then
                LoadMaze
                ResetActors
                StartReady Null
            End If
    End Select
    DrawFrame
End Sub

Private Sub DoStep(ByVal t As Long)
    Dim i As Long, oldR As Long, oldC As Long
    stepCount = stepCount + 1
    UpdateMode
    If frightLeft > 0 Then
        frightLeft = frightLeft - 1
        If frightLeft = 0 Then
            For i = 1 To 4
                gFright(i) = False
            Next
            SoundSetSiren SIREN_NORMAL
        End If
    End If

    oldR = aR(0): oldC = aC(0)
    MovePlayer t
    If Collide(-1, -1) Then Exit Sub
    MoveGhosts t
    If Collide(oldR, oldC) Then Exit Sub
    ReleaseGhosts

    If remaining = 0 Then
        gamePhase = PH_CLEARED
        SoundSilence
        SoundPlay fxClear
        phaseUntil = NowMs() + DurationMs(fxClear) + 600
    End If
End Sub

Private Sub UpdateMode()
    Dim i As Long
    If modeIndex > 6 Then Exit Sub
    modeLeft = modeLeft - 1
    If modeLeft > 0 Then Exit Sub
    modeIndex = modeIndex + 1
    If modeIndex <= 6 Then modeLeft = PHASE_STEPS(modeIndex)
    ' Ghosts reverse when the phase changes.
    For i = 1 To 4
        If gState(i) = ST_ACTIVE And Not gFright(i) Then aDir(i) = ReverseDir(aDir(i))
    Next
End Sub

Private Function IsScatter() As Boolean
    IsScatter = (modeIndex <= 6) And (modeIndex Mod 2 = 0)
End Function

Private Function Cell(ByVal r As Long, ByVal c As Long) As Long
    If r < 0 Or r >= ROWS Then
        Cell = WALL_CELL
    Else
        Cell = map(r, WrapCol(c))
    End If
End Function

Private Function PlayerOpen(ByVal r As Long, ByVal c As Long) As Boolean
    Dim v As Long
    v = Cell(r, c)
    PlayerOpen = (v <> WALL_CELL And v <> GATE_CELL)
End Function

Private Sub MovePlayer(ByVal t As Long)
    Dim d As Long, r As Long, c As Long, v As Long, i As Long
    If wantDir <> 0 Then
        If PlayerOpen(aR(0) + DR(wantDir), aC(0) + DC(wantDir)) Then aDir(0) = wantDir
    End If
    d = aDir(0)
    If d = 0 Then Exit Sub
    r = aR(0) + DR(d)
    c = WrapCol(aC(0) + DC(d))
    If Not PlayerOpen(r, c) Then Exit Sub
    MoveTo 0, r, c, t, STEP_MS
    face = d

    v = map(r, c)
    If v = DOT_CELL Then
        map(r, c) = EMPTY_CELL
        MazeFill c * TILE, r * TILE, TILE, TILE, C_BLACK
        remaining = remaining - 1
        AddScore 10
        chompToggle = Not chompToggle
        If chompToggle Then SoundPlay fxChomp1 Else SoundPlay fxChomp2
    ElseIf v = POWER_CELL Then
        map(r, c) = EMPTY_CELL
        remaining = remaining - 1
        AddScore 50
        frightLeft = FRIGHT_STEPS
        eatCount = 0
        For i = 1 To 4
            If gState(i) <> ST_PEN Then
                gFright(i) = True
                aDir(i) = ReverseDir(aDir(i))
            End If
        Next
        SoundPlay fxPowerUp
        SoundSetSiren SIREN_FRIGHT
    End If
End Sub

Private Sub MoveGhosts(ByVal t As Long)
    Dim i As Long, tr As Long, tc As Long, back As Long, best As Long, bestDist As Long
    Dim pass As Long, k As Long, d As Long, r As Long, c As Long, v As Long, dist As Long, ms As Long
    For i = 1 To 4
        gPrevR(i) = aR(i): gPrevC(i) = aC(i)
        If gState(i) = ST_EXITING Then
            MoveTo i, aR(i) - 1, aC(i), t, STEP_MS
            If aR(i) < spawnR - 1 Then
                gState(i) = ST_ACTIVE
                aDir(i) = 4
            End If
        ElseIf gState(i) = ST_ACTIVE Then
            ' Frightened ghosts move at half speed.
            If Not (gFright(i) And (stepCount Mod 2) = 1) Then
                GhostTarget i, tr, tc
                back = ReverseDir(aDir(i))
                best = 0
                bestDist = 2147483647
                pass = 0
                Do While pass < 2 And best = 0
                    For k = 0 To 3
                        d = TIE_ORDER(k)
                        If Not (pass = 0 And d = back) Then
                            r = aR(i) + DR(d)
                            c = WrapCol(aC(i) + DC(d))
                            v = Cell(r, c)
                            If v <> WALL_CELL And v <> GATE_CELL Then
                                dist = (tr - r) * (tr - r) + (tc - c) * (tc - c)
                                If dist < bestDist Then
                                    bestDist = dist
                                    best = d
                                End If
                            End If
                        End If
                    Next
                    pass = pass + 1
                Loop
                If best <> 0 Then
                    aDir(i) = best
                    If gFright(i) Then ms = 2 * STEP_MS Else ms = STEP_MS
                    MoveTo i, aR(i) + DR(best), WrapCol(aC(i) + DC(best)), t, ms
                End If
            End If
        End If
    Next
End Sub

Private Sub GhostTarget(ByVal i As Long, tr As Long, tc As Long)
    Dim d As Long, aheadR As Long, aheadC As Long, dr2 As Long, dc2 As Long
    If gFright(i) Then
        tr = Int(Rnd * ROWS)
        tc = Int(Rnd * COLS)
        Exit Sub
    End If
    If IsScatter() Then
        tr = gCornerR(i): tc = gCornerC(i)
        Exit Sub
    End If
    If aDir(0) <> 0 Then d = aDir(0) Else d = face
    Select Case i
        Case 1 ' Red chases the player.
            tr = aR(0): tc = aC(0)
        Case 2 ' Pink aims four tiles ahead.
            tr = aR(0) + 4 * DR(d): tc = aC(0) + 4 * DC(d)
        Case 3 ' Cyan reflects red across a point two tiles ahead.
            aheadR = aR(0) + 2 * DR(d): aheadC = aC(0) + 2 * DC(d)
            tr = 2 * aheadR - aR(1): tc = 2 * aheadC - aC(1)
        Case Else ' Orange chases from far away and retreats to its corner when close.
            dr2 = aR(0) - aR(i): dc2 = aC(0) - aC(i)
            If dr2 * dr2 + dc2 * dc2 > 64 Then
                tr = aR(0): tc = aC(0)
            Else
                tr = gCornerR(i): tc = gCornerC(i)
            End If
    End Select
End Sub

Private Sub ReleaseGhosts()
    Dim i As Long
    If frightLeft > 0 Then Exit Sub
    For i = 1 To 4
        If gState(i) = ST_EXITING Then Exit Sub ' One at a time through the gate.
    Next
    For i = 1 To 4
        If gState(i) = ST_PEN And stepCount >= gRelease(i) Then
            gState(i) = ST_EXITING
            Exit Sub
        End If
    Next
End Sub

' Same tile, or (after the ghosts move) the player and a ghost swapped head-on.
Private Function Collide(ByVal oldR As Long, ByVal oldC As Long) As Boolean
    Dim i As Long, hit As Boolean, k As Long
    For i = 1 To 4
        If gState(i) <> ST_PEN Then
            hit = (aR(i) = aR(0) And aC(i) = aC(0))
            If Not hit Then hit = (aR(i) = oldR And aC(i) = oldC And gPrevR(i) = aR(0) And gPrevC(i) = aC(0))
            If hit Then
                If gFright(i) Then
                    k = eatCount
                    If k > 3 Then k = 3
                    AddScore 200 * 2 ^ k
                    eatCount = eatCount + 1
                    gFright(i) = False
                    gState(i) = ST_PEN
                    Place i, spawnR, spawnC
                    gPrevR(i) = spawnR: gPrevC(i) = spawnC
                    gRelease(i) = stepCount + 8
                    SoundPlay fxEaten
                Else
                    gamePhase = PH_DYING
                    SoundSilence
                    SoundPlay fxDeath
                    phaseUntil = NowMs() + DurationMs(fxDeath) + 400
                    Collide = True
                    Exit Function
                End If
            End If
        End If
    Next
End Function

Private Sub AddScore(ByVal points As Long)
    score = score + points
    If score > highScore Then
        highScore = score
        highScoreDirty = True
    End If
End Sub

' ======================================================================
' High score file (shared with the other PC versions)
' ======================================================================

Private Sub LoadHighScore()
    Dim f As Integer, text As String
    highScore = 0
    On Error GoTo Done
    If Dir$(highScorePath) = "" Then Exit Sub
    f = FreeFile
    Open highScorePath For Input As #f
    Line Input #f, text
    Close #f
    text = Trim$(text)
    If IsNumeric(text) Then highScore = CLng(text)
Done:
End Sub

Private Sub SaveHighScore()
    Dim f As Integer, folder As String
    If Not highScoreDirty Then Exit Sub
    On Error GoTo Done
    folder = Left$(highScorePath, InStrRev(highScorePath, "\") - 1)
    If Dir$(folder, vbDirectory) = "" Then MkDir folder
    f = FreeFile
    Open highScorePath For Output As #f
    Print #f, CStr(highScore);
    Close #f
    highScoreDirty = False
Done:
End Sub

' ======================================================================
' Input
' ======================================================================

Private Sub Form_KeyDown(KeyCode As Integer, Shift As Integer)
    Select Case KeyCode
        Case vbKeyW, vbKeyUp: wantDir = 1
        Case vbKeyD, vbKeyRight: wantDir = 2
        Case vbKeyS, vbKeyDown: wantDir = 3
        Case vbKeyA, vbKeyLeft: wantDir = 4
        Case vbKeyN: NewGame
        Case vbKeyQ, vbKeyEscape: Unload Me
    End Select
    KeyCode = 0
End Sub

' The first connected game controller: returns 1 up, 2 right, 3 down, 4 left or 0.
Private Function ReadJoystick(fire As Boolean) As Long
    Dim info As JOYINFOEX, id As Long, t As Long
    Dim isLeft As Boolean, isRight As Boolean, isUp As Boolean, isDown As Boolean, count As Long
    fire = False
    info.dwSize = Len(info)
    info.dwFlags = &HFF
    If joyDevice < 0 Then
        t = NowMs()
        If t < joyNextScan Then Exit Function
        joyNextScan = t + 2000
        For id = 0 To 15
            If joyGetPosEx(id, info) = 0 Then
                joyDevice = id
                Exit For
            End If
        Next
        If joyDevice < 0 Then Exit Function
    End If
    If joyGetPosEx(joyDevice, info) <> 0 Then
        joyDevice = -1
        Exit Function
    End If
    fire = (info.dwButtons And 1) <> 0
    If info.dwPOV >= 0 And info.dwPOV < 36000 Then
        Select Case info.dwPOV
            Case 0: ReadJoystick = 1
            Case 9000: ReadJoystick = 2
            Case 18000: ReadJoystick = 3
            Case 27000: ReadJoystick = 4
        End Select
        Exit Function
    End If
    isLeft = info.dwXpos < 16384: isRight = info.dwXpos > 49152
    isUp = info.dwYpos < 16384: isDown = info.dwYpos > 49152
    count = -(isLeft + isRight + isUp + isDown)
    If count <> 1 Then Exit Function ' Diagonals leave the direction unchanged.
    If isUp Then
        ReadJoystick = 1
    ElseIf isRight Then
        ReadJoystick = 2
    ElseIf isDown Then
        ReadJoystick = 3
    Else
        ReadJoystick = 4
    End If
End Function

' ======================================================================
' Drawing
' ======================================================================

' Fills a rectangle of the maze bitmap with one palette colour.
Private Sub MazeFill(ByVal x As Long, ByVal y As Long, ByVal w As Long, ByVal h As Long, ByVal colour As Long)
    SelectObject mazeDC, brushes(colour)
    PatBlt mazeDC, x, y, w, h, PATCOPY
End Sub

' Draws an 8x8 pattern as runs of PX-sized blocks, on the form or into the maze bitmap.
Private Sub DrawPattern(ByVal index As Long, ByVal colour As Long, ByVal x0 As Long, ByVal y0 As Long, _
                        ByVal toMaze As Boolean)
    Dim x As Long, y As Long, bits As Long, runStart As Long
    For y = 0 To 7
        bits = pat(index, y)
        runStart = -1
        For x = 0 To 8
            If x < 8 And (bits And (&H80 \ (2 ^ x))) <> 0 Then
                If runStart < 0 Then runStart = x
            ElseIf runStart >= 0 Then
                If toMaze Then
                    MazeFill x0 + runStart * PX, y0 + y * PX, (x - runStart) * PX, PX, colour
                Else
                    Me.Line (x0 + runStart * PX, y0 + y * PX)-(x0 + x * PX - 1, y0 + (y + 1) * PX - 1), pal(colour), BF
                End If
                runStart = -1
            End If
        Next
    Next
End Sub

Private Sub Blit(ByVal index As Long, ByVal colour As Long, ByVal col As Single, ByVal row As Single)
    DrawPattern index, colour, CLng(BOARD_X + col * TILE), CLng(BOARD_Y + row * TILE), False
End Sub

' Walls, dots and the gate live in the maze bitmap, redrawn only when needed.
Private Sub DrawMaze(ByVal wallColour As Long)
    Dim r As Long, c As Long
    mazeWallColour = wallColour
    MazeFill 0, 0, COLS * TILE, ROWS * TILE, C_BLACK
    For r = 0 To ROWS - 1
        For c = 0 To COLS - 1
            Select Case map(r, c)
                Case WALL_CELL: DrawPattern P_WALL, wallColour, c * TILE, r * TILE, True
                Case DOT_CELL: DrawPattern P_DOT, C_WHITE, c * TILE, r * TILE, True
                Case GATE_CELL: DrawPattern P_GATE, C_WHITE, c * TILE, r * TILE, True
            End Select
        Next
    Next
End Sub

Private Sub DrawFrame()
    Dim t As Long, r As Long, c As Long, i As Long, wall As Long, flash As Boolean
    Dim sprite As Long, p As Single

    t = NowMs()
    Me.Cls
    DrawHud

    ' Walls flash white while the cleared-maze fanfare plays.
    wall = C_LIGHT_BLUE
    If gamePhase = PH_CLEARED And ((t \ 250) Mod 2) = 1 Then wall = C_WHITE
    If wall <> mazeWallColour Then DrawMaze wall
    BitBlt Me.hDC, BOARD_X, BOARD_Y, COLS * TILE, ROWS * TILE, mazeDC, 0, 0, SRCCOPY

    ' Power pellets blink during play.
    If Not (gamePhase = PH_PLAYING And ((t \ 200) Mod 2) = 1) Then
        For r = 0 To ROWS - 1
            For c = 0 To COLS - 1
                If map(r, c) = POWER_CELL Then Blit P_POWER, C_WHITE, c, r
            Next
        Next
    End If

    If gamePhase <> PH_DYING And gamePhase <> PH_CLEARED And gamePhase <> PH_GAME_OVER Then
        For i = 4 To 1 Step -1
            If gFright(i) Then
                flash = (frightLeft <= FLASH_STEPS And (frightLeft Mod 2) = 0)
                If flash Then
                    Blit P_SCARED, C_WHITE, PosX(i, t), PosY(i, t)
                Else
                    Blit P_SCARED, C_DARK_BLUE, PosX(i, t), PosY(i, t)
                End If
            Else
                Blit P_GHOST, gColour(i), PosX(i, t), PosY(i, t)
            End If
        Next
    End If

    If gamePhase <> PH_GAME_OVER Then
        sprite = face
        p = Progress(0, t)
        If gamePhase = PH_DYING Then sprite = 0
        If gamePhase = PH_PLAYING And p >= 0.5 And p < 1 Then sprite = 0
        Blit P_PLAYER + sprite, C_LIGHT_YELLOW, PosX(0, t), PosY(0, t)
    End If

    If gamePhase = PH_READY Then DrawCentered "READY", C_LIGHT_YELLOW, spawnR + 2
    If gamePhase = PH_GAME_OVER Then
        DrawCentered "GAME OVER", C_LIGHT_RED, spawnR + 2
        DrawCentered "N: NEW GAME  Q: QUIT", C_WHITE, spawnR + 4
    End If
    Me.Refresh
End Sub

Private Sub PrintAt(ByVal text As String, ByVal colour As Long, ByVal x As Long, ByVal y As Long)
    Me.ForeColor = pal(colour)
    Me.CurrentX = x
    Me.CurrentY = y
    Me.Print text
End Sub

Private Sub DrawHud()
    Dim i As Long, centre As Long, s As String
    Me.FontSize = TILE * 0.6 * 72 / (96 * PX / 3)
    centre = Me.ScaleWidth \ 2
    PrintAt "1UP", C_LIGHT_RED, TILE, TILE \ 8
    PrintAt Format$(score, "00000"), C_WHITE, TILE, TILE - TILE \ 8
    PrintAt "HIGH SCORE", C_LIGHT_RED, centre - Me.TextWidth("HIGH SCORE") \ 2, TILE \ 8
    s = Format$(highScore, "00000")
    PrintAt s, C_WHITE, centre - Me.TextWidth(s) \ 2, TILE - TILE \ 8
    ' Spare lives along the bottom.
    For i = 0 To lives - 2
        If i < 5 Then Blit P_PLAYER + 4, C_LIGHT_YELLOW, i * 2, ROWS
    Next
End Sub

Private Sub DrawCentered(ByVal text As String, ByVal colour As Long, ByVal row As Long)
    Dim w As Long, h As Long, x As Long, cy As Long
    Me.FontSize = TILE * 0.8 * 72 / (96 * PX / 3)
    w = Me.TextWidth(text)
    h = Me.TextHeight(text)
    x = (Me.ScaleWidth - w) \ 2
    cy = BOARD_Y + row * TILE + TILE \ 2
    Me.Line (x - 4, cy - TILE \ 2)-(x + w + 4, cy + TILE \ 2), pal(C_BLACK), BF
    PrintAt text, colour, x, cy - h \ 2
End Sub

' ======================================================================
' Sound: a two-voice square-wave synthesizer in the style of the TMS9919.
' Voice 1 plays effects; voice 2 plays the siren. Four waveOut buffers are
' refilled from the frame timer as the sound card finishes each one.
' ======================================================================

Private Sub OpenSound()
    Dim fmt As WAVEFORMATEX, i As Long
    hWave = 0
    fmt.wFormatTag = 1
    fmt.nChannels = 1
    fmt.nSamplesPerSec = RATE
    fmt.nAvgBytesPerSec = RATE * 2
    fmt.nBlockAlign = 2
    fmt.wBitsPerSample = 16
    fmt.cbSize = 0
    If waveOutOpen(hWave, -1, fmt, 0, 0, 0) <> 0 Then
        hWave = 0
        Exit Sub
    End If
    For i = 0 To 3
        hdrs(i).lpData = GlobalAlloc(GPTR, BUF_SAMPLES * 2)
        hdrs(i).dwBufferLength = BUF_SAMPLES * 2
        waveOutPrepareHeader hWave, hdrs(i), Len(hdrs(i))
        hdrs(i).dwFlags = hdrs(i).dwFlags Or WHDR_DONE
    Next
End Sub

Private Sub CloseSound()
    Dim i As Long
    If hWave = 0 Then Exit Sub
    waveOutReset hWave
    For i = 0 To 3
        waveOutUnprepareHeader hWave, hdrs(i), Len(hdrs(i))
        GlobalFree hdrs(i).lpData
    Next
    waveOutClose hWave
    hWave = 0
End Sub

Private Sub PumpSound()
    Dim i As Long
    If hWave = 0 Then Exit Sub
    For i = 0 To 3
        If (hdrs(i).dwFlags And WHDR_DONE) <> 0 Then
            FillSamples
            CopyMemory ByVal hdrs(i).lpData, samples(0), BUF_SAMPLES * 2
            hdrs(i).dwFlags = hdrs(i).dwFlags And Not WHDR_DONE
            waveOutWrite hWave, hdrs(i), Len(hdrs(i))
        End If
    Next
End Sub

' Start an effect unless a higher-priority one is still playing.
Private Sub SoundPlay(effect As Variant)
    If IsArray(fx) Then
        If effect(0) < fxPriority Then Exit Sub
    End If
    fx = effect
    fxPriority = effect(0)
    fxIndex = 1
    fxLeft = 0
    fxFreq = 0
End Sub

Private Sub SoundSetSiren(ByVal mode As Long)
    siren = mode
End Sub

Private Sub SoundSilence()
    fx = Empty
    fxFreq = 0
    siren = SIREN_OFF
End Sub

' Advance the effect and siren by one 8 ms tick.
Private Sub SoundTick()
    Dim divider As Long, r As Long, muted As Boolean
    If IsArray(fx) Then
        fxLeft = fxLeft - 1
        If fxLeft <= 0 Then
            If fxIndex > UBound(fx) Then
                fx = Empty
                fxFreq = 0
            Else
                divider = fx(fxIndex)
                fxLeft = fx(fxIndex + 1)
                fxIndex = fxIndex + 2
                If divider = 0 Then fxFreq = 0 Else fxFreq = CLOCK / divider
            End If
        End If
    End If

    ' Long effects (start, death, clear, game over) play with the siren muted.
    muted = False
    If IsArray(fx) Then muted = (fxPriority >= 4)
    If siren = SIREN_OFF Or muted Then
        sirenFreq = 0
        Exit Sub
    End If
    sirenPhase = sirenPhase + 1
    If siren = SIREN_FRIGHT Then
        divider = 320 - (sirenPhase And 7) * 16
    Else
        r = (sirenPhase \ 2) And 31
        If r >= 16 Then r = 31 - r
        divider = 190 - r * 4
    End If
    sirenFreq = CLOCK / divider
End Sub

Private Sub FillSamples()
    Dim i As Long, s As Double
    For i = 0 To BUF_SAMPLES - 1
        If sampleInTick = 0 Then SoundTick
        sampleInTick = sampleInTick + 1
        If sampleInTick >= RATE * TICK_MS \ 1000 Then sampleInTick = 0
        s = 0
        If fxFreq > 0 Then
            If phase1 < 0.5 Then s = s + 0.16 Else s = s - 0.16
            phase1 = phase1 + fxFreq / RATE
            If phase1 >= 1 Then phase1 = phase1 - 1
        End If
        If sirenFreq > 0 Then
            If phase2 < 0.5 Then s = s + 0.05 Else s = s - 0.05
            phase2 = phase2 + sirenFreq / RATE
            If phase2 >= 1 Then phase2 = phase2 - 1
        End If
        samples(i) = CInt(s * 32767)
    Next
End Sub
