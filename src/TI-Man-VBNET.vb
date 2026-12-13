' ******************************************************
' TI-Man: Pac-Man Clone for TI-99/4A (Windows VB.NET version)
' ******************************************************
'
' A Windows Forms port of the TI-99/4A game, translated from the C# version.
' It uses the same 22-by-17 maze, ghost rules, 8x8 patterns, TMS9918A colours
' and TMS9919-style sound effects, and glides the player and ghosts between
' tiles. Written for the Visual Basic compiler that ships with the .NET
' Framework 4.x on Windows (see scripts\run-vbnet.ps1).

Option Strict On
Option Explicit On

Imports System.Collections.Generic
Imports System.Diagnostics
Imports System.Drawing
Imports System.Drawing.Drawing2D
Imports System.Drawing.Imaging
Imports System.IO
Imports System.Runtime.InteropServices
Imports System.Threading
Imports System.Windows.Forms

Namespace TIMan

    Module Program
        <DllImport("user32.dll")>
        Private Function SetProcessDPIAware() As Boolean
        End Function

        <STAThread>
        Sub Main()
            ' Draw at the display's real resolution so the 8x8 patterns stay sharp.
            Try
                SetProcessDPIAware()
            Catch ex As Exception
            End Try
            Application.EnableVisualStyles()
            Application.SetCompatibleTextRenderingDefault(False)
            Application.Run(New GameForm())
        End Sub
    End Module

    ' ------------------------------------------------------------------
    ' TMS9918A palette and 8x8 patterns
    ' ------------------------------------------------------------------
    Module Gfx
        ' VDP colours 0-15 (0 is transparent).
        Public ReadOnly Palette As Color() = {
            Color.Transparent,
            Color.FromArgb(&H0, &H0, &H0), Color.FromArgb(&H21, &HC8, &H42),
            Color.FromArgb(&H5E, &HDC, &H78), Color.FromArgb(&H54, &H55, &HED),
            Color.FromArgb(&H7D, &H76, &HFC), Color.FromArgb(&HD4, &H52, &H4D),
            Color.FromArgb(&H42, &HEB, &HF5), Color.FromArgb(&HFC, &H55, &H54),
            Color.FromArgb(&HFF, &H79, &H78), Color.FromArgb(&HD4, &HC1, &H54),
            Color.FromArgb(&HE6, &HCE, &H80), Color.FromArgb(&H21, &HB0, &H3B),
            Color.FromArgb(&HC9, &H5B, &HBA), Color.FromArgb(&HCC, &HCC, &HCC),
            Color.FromArgb(&HFF, &HFF, &HFF)
        }

        Public Const Black As Integer = 1, DarkBlue As Integer = 4, LightBlue As Integer = 5, Cyan As Integer = 7
        Public Const LightRed As Integer = 9, DarkYellow As Integer = 10, LightYellow As Integer = 11
        Public Const Magenta As Integer = 13, White As Integer = 15

        Public ReadOnly Wall As Byte() = {&HFF, &HFF, &HFF, &HFF, &HFF, &HFF, &HFF, &HFF}
        Public ReadOnly Dot As Byte() = {&H0, &H0, &H0, &H18, &H18, &H0, &H0, &H0}
        Public ReadOnly Power As Byte() = {&H0, &H3C, &H7E, &H7E, &H7E, &H7E, &H3C, &H0}
        Public ReadOnly Gate As Byte() = {&H0, &H0, &H0, &HFF, &HFF, &H0, &H0, &H0}

        ' Player: index 0 closed mouth, 1-4 open mouth facing up/right/down/left.
        Public ReadOnly Player As Byte()() = {
            New Byte() {&H3C, &H7E, &HFF, &HFF, &HFF, &HFF, &H7E, &H3C},
            New Byte() {&H0, &H62, &HE3, &HF7, &HDF, &HFF, &H7E, &H3C},
            New Byte() {&H3C, &H7E, &HEE, &HF8, &HF0, &HF8, &H7E, &H3C},
            New Byte() {&H3C, &H7E, &HFF, &HDF, &HF7, &HE3, &H62, &H0},
            New Byte() {&H3C, &H7E, &H77, &H1F, &HF, &H1F, &H7E, &H3C}
        }
        Public ReadOnly Ghost As Byte() = {&H3C, &H7E, &HDB, &HFF, &HFF, &HFF, &HFF, &HFF}
        Public ReadOnly Scared As Byte() = {&H3C, &H7E, &HFF, &HDB, &HFF, &HA5, &HDB, &HFF}

        Private ReadOnly cache As New Dictionary(Of Tuple(Of Byte(), Integer), Bitmap)()

        ' An 8x8 bitmap of a pattern in one colour on a transparent background.
        Public Function Pattern(rows As Byte(), colour As Integer) As Bitmap
            Dim key = Tuple.Create(rows, colour)
            Dim bmp As Bitmap = Nothing
            If cache.TryGetValue(key, bmp) Then Return bmp
            bmp = New Bitmap(8, 8, PixelFormat.Format32bppArgb)
            For y As Integer = 0 To 7
                For x As Integer = 0 To 7
                    If (rows(y) And (&H80 >> x)) <> 0 Then bmp.SetPixel(x, y, Palette(colour))
                Next
            Next
            cache(key) = bmp
            Return bmp
        End Function
    End Module

    ' ------------------------------------------------------------------
    ' Sound: a two-voice square-wave synthesizer in the style of the TMS9919.
    ' Voice 1 plays effects from tables of (divider, ticks) pairs; voice 2 plays
    ' the background siren. One tick is 8 ms, as in the assembly version.
    ' ------------------------------------------------------------------
    NotInheritable Class SoundEngine
        Implements IDisposable

        Public Shared ReadOnly Chomp1 As Integer() = {1, 215, 2, 256, 2, 304, 2, 362, 2, 430, 2}
        Public Shared ReadOnly Chomp2 As Integer() = {1, 430, 2, 362, 2, 304, 2, 256, 2, 215, 2}
        Public Shared ReadOnly PowerUp As Integer() = {2, 285, 6, 214, 6, 170, 6, 143, 6, 107, 10}
        Public Shared ReadOnly GhostEaten As Integer() = {
            3, 508, 1, 443, 1, 385, 1, 335, 1, 292, 1, 254, 1, 221, 1, 193, 1, 168, 1,
            146, 1, 127, 1, 111, 1, 96, 1, 84, 1, 73, 1, 64, 1, 64, 8
        }
        Public Shared ReadOnly Death As Integer() = {
            4, 124, 2, 133, 2, 143, 2, 154, 2, 165, 2, 178, 2,
            141, 2, 152, 2, 163, 2, 175, 2, 188, 2, 202, 2,
            160, 2, 172, 2, 185, 2, 199, 2, 213, 2, 229, 2,
            182, 2, 196, 2, 210, 2, 226, 2, 243, 2, 261, 2,
            207, 2, 223, 2, 239, 2, 257, 2, 276, 2, 296, 2,
            236, 2, 253, 2, 272, 2, 292, 2, 313, 2, 336, 2,
            268, 2, 287, 2, 309, 2, 331, 2, 356, 2, 382, 2,
            304, 2, 327, 2, 351, 2, 377, 2, 405, 2, 434, 2,
            0, 10, 621, 10, 0, 6, 746, 16
        }
        Public Shared ReadOnly Start As Integer() = {
            4, 214, 18, 170, 18, 143, 18, 107, 36, 0, 4, 143, 18, 127, 18, 113, 18, 107, 54
        }
        Public Shared ReadOnly Clear As Integer() = {4, 170, 14, 143, 14, 107, 14, 85, 14, 107, 60}
        Public Shared ReadOnly GameOver As Integer() = {4, 427, 38, 570, 38, 854, 88}

        Public Const TickMs As Integer = 8
        Public Const SirenOff As Integer = 0, SirenNormal As Integer = 1, SirenFright As Integer = 2

        ' Length of an effect in milliseconds.
        Public Shared Function DurationMs(fx As Integer()) As Integer
            Dim ticks As Integer = 0
            For i As Integer = 2 To fx.Length - 1 Step 2
                ticks += fx(i)
            Next
            Return ticks * TickMs
        End Function

        Private Const Rate As Integer = 22050
        Private Const TickSamples As Integer = Rate * TickMs \ 1000
        Private Const BufferSamples As Integer = 1024
        Private Const BufferCount As Integer = 4
        Private Const Clock As Double = 111861.0

        Private ReadOnly sync As New Object()
        Private fx As Integer()
        Private fxIndex, fxLeft, fxPriority As Integer
        Private fxFreq As Double
        Private siren As Integer
        Private sirenPhase As Integer
        Private sirenFreq As Double
        Private phase1, phase2 As Double
        Private sampleInTick As Integer

        Private wave As IntPtr = IntPtr.Zero
        Private headers, data As IntPtr()
        Private pumpThread As Thread
        Private running As Boolean

        Public Sub New()
            Try
                Open()
            Catch ex As Exception
                wave = IntPtr.Zero
            End Try
        End Sub

        ' Start an effect unless a higher-priority one is still playing.
        Public Sub Play(effect As Integer())
            SyncLock sync
                If fx IsNot Nothing AndAlso effect(0) < fxPriority Then Return
                fx = effect
                fxPriority = effect(0)
                fxIndex = 1
                fxLeft = 0
                fxFreq = 0
            End SyncLock
        End Sub

        Public Sub SetSiren(mode As Integer)
            SyncLock sync
                siren = mode
            End SyncLock
        End Sub

        Public Sub Silence()
            SyncLock sync
                fx = Nothing
                fxFreq = 0
                siren = SirenOff
            End SyncLock
        End Sub

        ' Advance the effect and siren by one 8 ms tick (called with sync held).
        Private Sub Tick()
            If fx IsNot Nothing Then
                fxLeft -= 1
                If fxLeft <= 0 Then
                    If fxIndex >= fx.Length Then
                        fx = Nothing
                        fxFreq = 0
                    Else
                        Dim divider As Integer = fx(fxIndex)
                        fxLeft = fx(fxIndex + 1)
                        fxIndex += 2
                        fxFreq = If(divider = 0, 0, Clock / divider)
                    End If
                End If
            End If

            ' Long effects (start, death, clear, game over) play with the siren muted.
            Dim muted As Boolean = fx IsNot Nothing AndAlso fxPriority >= 4
            If siren = SirenOff OrElse muted Then
                sirenFreq = 0
                Return
            End If
            sirenPhase += 1
            Dim divider2 As Integer
            If siren = SirenFright Then
                divider2 = 320 - ((sirenPhase And 7) << 4)
            Else
                Dim r As Integer = (sirenPhase >> 1) And 31
                If r >= 16 Then r = 31 - r
                divider2 = 190 - (r << 2)
            End If
            sirenFreq = Clock / divider2
        End Sub

        Private Sub Fill(buffer As Short())
            SyncLock sync
                For i As Integer = 0 To buffer.Length - 1
                    If sampleInTick = 0 Then Tick()
                    sampleInTick += 1
                    If sampleInTick >= TickSamples Then sampleInTick = 0
                    Dim s As Double = 0
                    If fxFreq > 0 Then
                        s += If(phase1 < 0.5, 0.16, -0.16)
                        phase1 += fxFreq / Rate
                        If phase1 >= 1 Then phase1 -= 1
                    End If
                    If sirenFreq > 0 Then
                        s += If(phase2 < 0.5, 0.05, -0.05)
                        phase2 += sirenFreq / Rate
                        If phase2 >= 1 Then phase2 -= 1
                    End If
                    buffer(i) = CShort(s * 32767)
                Next
            End SyncLock
        End Sub

        ' --- winmm waveOut plumbing ---

        <StructLayout(LayoutKind.Sequential, Pack:=2)>
        Private Structure WaveFormat
            Public FormatTag, Channels As UShort
            Public SamplesPerSec, AvgBytesPerSec As Integer
            Public BlockAlign, BitsPerSample, Size As UShort
        End Structure

        <DllImport("winmm.dll")>
        Private Shared Function waveOutOpen(ByRef hwo As IntPtr, device As Integer, ByRef format As WaveFormat,
                                            callback As IntPtr, instance As IntPtr, flags As Integer) As Integer
        End Function
        <DllImport("winmm.dll")>
        Private Shared Function waveOutPrepareHeader(hwo As IntPtr, header As IntPtr, size As Integer) As Integer
        End Function
        <DllImport("winmm.dll")>
        Private Shared Function waveOutUnprepareHeader(hwo As IntPtr, header As IntPtr, size As Integer) As Integer
        End Function
        <DllImport("winmm.dll")>
        Private Shared Function waveOutWrite(hwo As IntPtr, header As IntPtr, size As Integer) As Integer
        End Function
        <DllImport("winmm.dll")>
        Private Shared Function waveOutReset(hwo As IntPtr) As Integer
        End Function
        <DllImport("winmm.dll")>
        Private Shared Function waveOutClose(hwo As IntPtr) As Integer
        End Function

        ' WAVEHDR is read and written by offset so it works in 32- and 64-bit processes.
        Private Shared ReadOnly Property HeaderSize As Integer
            Get
                Return 4 * IntPtr.Size + 16
            End Get
        End Property
        Private Shared ReadOnly Property FlagsOffset As Integer
            Get
                Return 2 * IntPtr.Size + 8
            End Get
        End Property
        Private Const WhdrDone As Integer = 1

        Private Sub Open()
            Dim format As New WaveFormat With {
                .FormatTag = 1, .Channels = 1, .SamplesPerSec = Rate,
                .AvgBytesPerSec = Rate * 2, .BlockAlign = 2, .BitsPerSample = 16, .Size = 0
            }
            If waveOutOpen(wave, -1, format, IntPtr.Zero, IntPtr.Zero, 0) <> 0 Then
                wave = IntPtr.Zero
                Return
            End If
            headers = New IntPtr(BufferCount - 1) {}
            data = New IntPtr(BufferCount - 1) {}
            For i As Integer = 0 To BufferCount - 1
                data(i) = Marshal.AllocHGlobal(BufferSamples * 2)
                headers(i) = Marshal.AllocHGlobal(HeaderSize)
                For b As Integer = 0 To HeaderSize - 1
                    Marshal.WriteByte(headers(i), b, 0)
                Next
                Marshal.WriteIntPtr(headers(i), 0, data(i))
                Marshal.WriteInt32(headers(i), IntPtr.Size, BufferSamples * 2)
                waveOutPrepareHeader(wave, headers(i), HeaderSize)
                Marshal.WriteInt32(headers(i), FlagsOffset,
                                   Marshal.ReadInt32(headers(i), FlagsOffset) Or WhdrDone)
            Next
            Volatile.Write(running, True)
            pumpThread = New Thread(AddressOf Pump) With {.IsBackground = True, .Name = "TI-Man sound"}
            pumpThread.Start()
        End Sub

        Private Sub Pump()
            Dim buffer(BufferSamples - 1) As Short
            While Volatile.Read(running)
                Dim wrote As Boolean = False
                For i As Integer = 0 To BufferCount - 1
                    Dim flags As Integer = Marshal.ReadInt32(headers(i), FlagsOffset)
                    If (flags And WhdrDone) = 0 Then Continue For
                    Fill(buffer)
                    Marshal.Copy(buffer, 0, data(i), BufferSamples)
                    Marshal.WriteInt32(headers(i), FlagsOffset, flags And Not WhdrDone)
                    waveOutWrite(wave, headers(i), HeaderSize)
                    wrote = True
                Next
                If Not wrote Then Thread.Sleep(4)
            End While
        End Sub

        Public Sub Dispose() Implements IDisposable.Dispose
            If wave = IntPtr.Zero Then Return
            Volatile.Write(running, False)
            If pumpThread IsNot Nothing Then pumpThread.Join(500)
            waveOutReset(wave)
            For i As Integer = 0 To BufferCount - 1
                waveOutUnprepareHeader(wave, headers(i), HeaderSize)
                Marshal.FreeHGlobal(headers(i))
                Marshal.FreeHGlobal(data(i))
            Next
            waveOutClose(wave)
            wave = IntPtr.Zero
        End Sub
    End Class

    ' ------------------------------------------------------------------
    ' Joystick through winmm: the first connected game controller.
    ' ------------------------------------------------------------------
    Module Joystick
        <StructLayout(LayoutKind.Sequential)>
        Private Structure JoyInfoEx
            Public Size, Flags, X, Y, Z, R, U, V, Buttons, ButtonNumber, Pov, Reserved1, Reserved2 As Integer
        End Structure

        <DllImport("winmm.dll")>
        Private Function joyGetPosEx(id As Integer, ByRef info As JoyInfoEx) As Integer
        End Function

        Private device As Integer = -1
        Private nextScan As Long

        ' Returns a direction (1 up, 2 right, 3 down, 4 left, 0 none) and the fire button.
        Public Function Read(ByRef fire As Boolean) As Integer
            fire = False
            Dim now As Long = Environment.TickCount
            Dim info As New JoyInfoEx With {.Size = Marshal.SizeOf(GetType(JoyInfoEx)), .Flags = &HFF}
            If device < 0 Then
                If now < nextScan Then Return 0
                nextScan = now + 2000
                For id As Integer = 0 To 15
                    If joyGetPosEx(id, info) = 0 Then
                        device = id
                        Exit For
                    End If
                Next
                If device < 0 Then Return 0
            End If
            If joyGetPosEx(device, info) <> 0 Then
                device = -1
                Return 0
            End If
            fire = (info.Buttons And 1) <> 0
            If info.Pov >= 0 AndAlso info.Pov < 36000 Then
                Select Case info.Pov
                    Case 0 : Return 1
                    Case 9000 : Return 2
                    Case 18000 : Return 3
                    Case 27000 : Return 4
                    Case Else : Return 0
                End Select
            End If
            Dim left As Boolean = info.X < 16384, right As Boolean = info.X > 49152
            Dim up As Boolean = info.Y < 16384, down As Boolean = info.Y > 49152
            Dim count As Integer = If(left, 1, 0) + If(right, 1, 0) + If(up, 1, 0) + If(down, 1, 0)
            If count <> 1 Then Return 0 ' Diagonals leave the direction unchanged.
            If up Then Return 1
            If right Then Return 2
            If down Then Return 3
            Return 4
        End Function
    End Module

    ' ------------------------------------------------------------------
    ' Actors
    ' ------------------------------------------------------------------
    Class Actor
        Public R, C, Dir As Integer
        Public FromR, FromC As Single
        Public MoveStart As Long
        Public MoveMs As Integer = 1

        Public Sub Place(row As Integer, col As Integer)
            R = row : C = col : FromR = row : FromC = col : MoveStart = 0
        End Sub

        Public Sub MoveTo(row As Integer, col As Integer, now As Long, ms As Integer)
            FromR = R : FromC = C
            If Math.Abs(col - C) > 1 Then FromC = col ' The tunnel wraps without gliding across the screen.
            R = row : C = col : MoveStart = now : MoveMs = ms
        End Sub

        Public Function Progress(now As Long) As Single
            Dim t As Single = CSng(now - MoveStart) / MoveMs
            If t < 0 Then Return 0
            If t > 1 Then Return 1
            Return t
        End Function

        Public Function Position(now As Long) As PointF
            Dim t As Single = Progress(now)
            Return New PointF(FromC + (C - FromC) * t, FromR + (R - FromR) * t)
        End Function
    End Class

    Enum GhostState
        Pen
        Exiting
        Active
    End Enum

    Class Ghost
        Inherits Actor
        Public Colour, CornerR, CornerC As Integer
        Public State As GhostState
        Public Frightened As Boolean
        Public ReleaseStep As Integer
        Public PrevR, PrevC As Integer
    End Class

    Enum Phase
        Ready
        Playing
        Dying
        Cleared
        GameOver
    End Enum

    ' ------------------------------------------------------------------
    ' The game
    ' ------------------------------------------------------------------
    NotInheritable Class GameForm
        Inherits Form

        Private Const Rows As Integer = 22, Cols As Integer = 17
        ' Each TI pixel is drawn as a PixelScale-by-PixelScale block: 3 at 100% display scaling.
        Private Shared ReadOnly PixelScale As Integer = DisplayScale()
        Private Shared ReadOnly Tile As Integer = 8 * PixelScale
        Private Shared ReadOnly BoardX As Integer = Tile, BoardY As Integer = 2 * Tile
        Private Const StepMs As Integer = 140
        Private Const FrightSteps As Integer = 40, FlashSteps As Integer = 10
        Private Const Empty As Integer = 0, WallCell As Integer = 1, DotCell As Integer = 2
        Private Const PowerCell As Integer = 3, GateCell As Integer = 4

        Private Shared ReadOnly Maze As String() = {
            "#################",
            "#.......#.......#",
            "#o##.##.#.##.##o#",
            "#.##.##.#.##.##.#",
            "#...............#",
            "#.##.#.###.#.##.#",
            "#....#..#..#....#",
            "####.## # ##.####",
            "   #.#     #.#   ",
            "####.# #-# #.####",
            "    .  #G#  .    ",
            "####.# ### #.####",
            "   #.#     #.#   ",
            "####.# ### #.####",
            "#.......#.......#",
            "#.##.##.#.##.##.#",
            "#o.#....T....#.o#",
            "##.#.#.###.#.#.##",
            "#....#..#..#....#",
            "#.#####.#.#####.#",
            "#...............#",
            "#################"
        }

        ' Up, right, down, left; ghosts break ties in up/left/down/right order.
        Private Shared ReadOnly DR As Integer() = {0, -1, 0, 1, 0}
        Private Shared ReadOnly DC As Integer() = {0, 0, 1, 0, -1}
        Private Shared ReadOnly TieOrder As Integer() = {1, 4, 3, 2}
        ' Scatter/chase phase lengths in steps; even phases scatter, then chase forever.
        Private Shared ReadOnly PhaseSteps As Integer() = {20, 60, 20, 60, 15, 60, 15}

        Private ReadOnly map(Rows - 1, Cols - 1) As Integer
        Private ReadOnly player As New Actor()
        Private ReadOnly ghosts(3) As Ghost
        Private ReadOnly rng As New Random()
        Private ReadOnly clock As Stopwatch = Stopwatch.StartNew()
        Private ReadOnly sound As New SoundEngine()
        Private ReadOnly timer As New System.Windows.Forms.Timer()
        Private ReadOnly hudFont As New Font("Consolas", Tile * 0.6F, FontStyle.Bold, GraphicsUnit.Pixel)
        Private ReadOnly bigFont As New Font("Consolas", Tile * 0.85F, FontStyle.Bold, GraphicsUnit.Pixel)

        Private Shared Function DisplayScale() As Integer
            Using g As Graphics = Graphics.FromHwnd(IntPtr.Zero)
                Return Math.Max(1, CInt(Math.Round(3 * g.DpiY / 96.0F)))
            End Using
        End Function

        Private startR, startC, spawnR, spawnC As Integer
        Private score, highScore, lives, remaining As Integer
        Private wantDir As Integer, face As Integer = 2, stepCount, frightLeft, eatCount, modeIndex, modeLeft As Integer
        Private chompToggle, joyFireWasDown, highScoreDirty As Boolean
        Private gamePhase As Phase
        Private phaseUntil, nextStep As Long
        Private highScorePath As String

        Public Sub New()
            Text = "TI-Man"
            BackColor = Gfx.Palette(Gfx.Black)
            ClientSize = New Size((Cols + 2) * Tile, (Rows + 3) * Tile)
            FormBorderStyle = FormBorderStyle.FixedSingle
            MaximizeBox = False
            StartPosition = FormStartPosition.CenterScreen
            DoubleBuffered = True
            KeyPreview = True

            Dim colours As Integer() = {Gfx.LightRed, Gfx.Magenta, Gfx.Cyan, Gfx.DarkYellow}
            Dim corners As Integer(,) = {{0, 16}, {0, 0}, {21, 16}, {21, 0}}
            For i As Integer = 0 To 3
                ghosts(i) = New Ghost With {.Colour = colours(i), .CornerR = corners(i, 0), .CornerC = corners(i, 1)}
            Next

            LoadHighScore()
            NewGame()

            timer.Interval = 10
            AddHandler timer.Tick, Sub(s, e) Frame()
            timer.Start()
        End Sub

        Private ReadOnly Property Now As Long
            Get
                Return clock.ElapsedMilliseconds
            End Get
        End Property

        ' --- Setup ---

        Private Sub NewGame()
            score = 0
            lives = 3
            LoadMaze()
            ResetActors()
            StartReady(SoundEngine.Start)
        End Sub

        Private Sub LoadMaze()
            remaining = 0
            For r As Integer = 0 To Rows - 1
                For c As Integer = 0 To Cols - 1
                    Dim ch As Char = Maze(r)(c)
                    Dim cell As Integer = Empty
                    Select Case ch
                        Case "#"c : cell = WallCell
                        Case "."c : cell = DotCell
                        Case "o"c : cell = PowerCell
                        Case "-"c : cell = GateCell
                        Case "T"c : startR = r : startC = c
                        Case "G"c : spawnR = r : spawnC = c
                    End Select
                    If cell = DotCell OrElse cell = PowerCell Then remaining += 1
                    map(r, c) = cell
                Next
            Next
        End Sub

        Private Sub ResetActors()
            player.Place(startR, startC)
            player.Dir = 0
            wantDir = 0
            face = 2
            stepCount = 0
            frightLeft = 0
            eatCount = 0
            modeIndex = 0
            modeLeft = PhaseSteps(0)
            For i As Integer = 0 To 3
                Dim g As Ghost = ghosts(i)
                g.Place(spawnR, spawnC)
                g.PrevR = spawnR : g.PrevC = spawnC
                g.Dir = 1
                g.State = GhostState.Pen
                g.Frightened = False
                g.ReleaseStep = i * 8
            Next
        End Sub

        Private Sub StartReady(jingle As Integer())
            gamePhase = Phase.Ready
            sound.Silence()
            Dim ms As Integer = 1200
            If jingle IsNot Nothing Then
                sound.Play(jingle)
                ms = SoundEngine.DurationMs(jingle) + 150
            End If
            phaseUntil = Now + ms
        End Sub

        ' --- Main loop ---

        Private Sub Frame()
            Dim t As Long = Now
            Dim fire As Boolean
            Dim joy As Integer = Joystick.Read(fire)
            If joy <> 0 Then wantDir = joy
            If fire AndAlso Not joyFireWasDown AndAlso gamePhase = Phase.GameOver Then NewGame()
            joyFireWasDown = fire

            Select Case gamePhase
                Case Phase.Ready
                    If t >= phaseUntil Then
                        gamePhase = Phase.Playing
                        nextStep = t
                        sound.SetSiren(SoundEngine.SirenNormal)
                    End If
                Case Phase.Playing
                    ' Catch up at most a few steps if the window was busy.
                    Dim n As Integer = 0
                    While n < 3 AndAlso gamePhase = Phase.Playing AndAlso t >= nextStep
                        nextStep += StepMs
                        DoStep(nextStep - StepMs)
                        n += 1
                    End While
                    If t >= nextStep Then nextStep = t + StepMs
                Case Phase.Dying
                    If t >= phaseUntil Then
                        lives -= 1
                        If lives <= 0 Then
                            gamePhase = Phase.GameOver
                            sound.Silence()
                            sound.Play(SoundEngine.GameOver)
                            SaveHighScore()
                        Else
                            ResetActors()
                            StartReady(Nothing)
                        End If
                    End If
                Case Phase.Cleared
                    If t >= phaseUntil Then
                        LoadMaze()
                        ResetActors()
                        StartReady(Nothing)
                    End If
            End Select
            Invalidate()
        End Sub

        Private Sub DoStep(t As Long)
            stepCount += 1
            UpdateMode()
            If frightLeft > 0 Then
                frightLeft -= 1
                If frightLeft = 0 Then
                    For Each g As Ghost In ghosts
                        g.Frightened = False
                    Next
                    sound.SetSiren(SoundEngine.SirenNormal)
                End If
            End If

            Dim oldR As Integer = player.R, oldC As Integer = player.C
            MovePlayer(t)
            If Collide(-1, -1) Then Return
            MoveGhosts(t)
            If Collide(oldR, oldC) Then Return
            ReleaseGhosts()

            If remaining = 0 Then
                gamePhase = Phase.Cleared
                sound.Silence()
                sound.Play(SoundEngine.Clear)
                phaseUntil = Now + SoundEngine.DurationMs(SoundEngine.Clear) + 600
            End If
        End Sub

        Private Sub UpdateMode()
            If modeIndex >= PhaseSteps.Length Then Return
            modeLeft -= 1
            If modeLeft > 0 Then Return
            modeIndex += 1
            If modeIndex < PhaseSteps.Length Then modeLeft = PhaseSteps(modeIndex)
            ' Ghosts reverse when the phase changes.
            For Each g As Ghost In ghosts
                If g.State = GhostState.Active AndAlso Not g.Frightened Then g.Dir = Reverse(g.Dir)
            Next
        End Sub

        Private ReadOnly Property Scatter As Boolean
            Get
                Return modeIndex < PhaseSteps.Length AndAlso modeIndex Mod 2 = 0
            End Get
        End Property

        Private Shared Function Reverse(dir As Integer) As Integer
            Return If(dir = 0, 0, ((dir + 1) Mod 4) + 1)
        End Function

        Private Shared Function WrapCol(c As Integer) As Integer
            If c < 0 Then Return Cols - 1
            If c >= Cols Then Return 0
            Return c
        End Function

        Private Function Cell(r As Integer, c As Integer) As Integer
            If r < 0 OrElse r >= Rows Then Return WallCell
            Return map(r, WrapCol(c))
        End Function

        Private Function PlayerOpen(r As Integer, c As Integer) As Boolean
            Dim value As Integer = Cell(r, c)
            Return value <> WallCell AndAlso value <> GateCell
        End Function

        Private Sub MovePlayer(t As Long)
            If wantDir <> 0 AndAlso PlayerOpen(player.R + DR(wantDir), player.C + DC(wantDir)) Then
                player.Dir = wantDir
            End If
            Dim d As Integer = player.Dir
            If d = 0 Then Return
            Dim r As Integer = player.R + DR(d), c As Integer = WrapCol(player.C + DC(d))
            If Not PlayerOpen(r, c) Then Return
            player.MoveTo(r, c, t, StepMs)
            face = d

            Dim value As Integer = map(r, c)
            If value = DotCell Then
                map(r, c) = Empty
                remaining -= 1
                AddScore(10)
                chompToggle = Not chompToggle
                sound.Play(If(chompToggle, SoundEngine.Chomp1, SoundEngine.Chomp2))
            ElseIf value = PowerCell Then
                map(r, c) = Empty
                remaining -= 1
                AddScore(50)
                frightLeft = FrightSteps
                eatCount = 0
                For Each g As Ghost In ghosts
                    If g.State = GhostState.Pen Then Continue For
                    g.Frightened = True
                    g.Dir = Reverse(g.Dir)
                Next
                sound.Play(SoundEngine.PowerUp)
                sound.SetSiren(SoundEngine.SirenFright)
            End If
        End Sub

        Private Sub MoveGhosts(t As Long)
            For Each g As Ghost In ghosts
                g.PrevR = g.R : g.PrevC = g.C
                If g.State = GhostState.Pen Then Continue For
                If g.State = GhostState.Exiting Then
                    g.MoveTo(g.R - 1, g.C, t, StepMs)
                    If g.R < spawnR - 1 Then
                        g.State = GhostState.Active
                        g.Dir = 4
                    End If
                    Continue For
                End If
                ' Frightened ghosts move at half speed.
                If g.Frightened AndAlso (stepCount And 1) = 1 Then Continue For

                Dim tr, tc As Integer
                Target(g, tr, tc)
                Dim best As Integer = 0, bestDist As Integer = Integer.MaxValue
                Dim back As Integer = Reverse(g.Dir)
                Dim pass As Integer = 0
                While pass < 2 AndAlso best = 0
                    For Each d As Integer In TieOrder
                        If pass = 0 AndAlso d = back Then Continue For
                        Dim r As Integer = g.R + DR(d), c As Integer = WrapCol(g.C + DC(d))
                        Dim value As Integer = Cell(r, c)
                        If value = WallCell OrElse value = GateCell Then Continue For
                        Dim dr2 As Integer = tr - r, dc2 As Integer = tc - c
                        Dim dist As Integer = dr2 * dr2 + dc2 * dc2
                        If dist < bestDist Then
                            bestDist = dist
                            best = d
                        End If
                    Next
                    pass += 1
                End While
                If best = 0 Then Continue For
                g.Dir = best
                g.MoveTo(g.R + DR(best), WrapCol(g.C + DC(best)), t, If(g.Frightened, 2 * StepMs, StepMs))
            Next
        End Sub

        Private Sub Target(g As Ghost, ByRef tr As Integer, ByRef tc As Integer)
            If g.Frightened Then
                tr = rng.Next(Rows)
                tc = rng.Next(Cols)
                Return
            End If
            If Scatter Then
                tr = g.CornerR : tc = g.CornerC
                Return
            End If
            Dim d As Integer = If(player.Dir = 0, face, player.Dir)
            Dim pr As Integer = player.R, pc As Integer = player.C
            If g Is ghosts(0) Then
                tr = pr : tc = pc ' Red chases the player.
            ElseIf g Is ghosts(1) Then
                tr = pr + 4 * DR(d) : tc = pc + 4 * DC(d) ' Pink aims four tiles ahead.
            ElseIf g Is ghosts(2) Then
                ' Cyan reflects the red ghost across a point two tiles ahead.
                Dim ar As Integer = pr + 2 * DR(d), ac As Integer = pc + 2 * DC(d)
                tr = 2 * ar - ghosts(0).R : tc = 2 * ac - ghosts(0).C
            Else
                ' Orange chases from far away and retreats to its corner when close.
                Dim dr2 As Integer = pr - g.R, dc2 As Integer = pc - g.C
                If dr2 * dr2 + dc2 * dc2 > 64 Then
                    tr = pr : tc = pc
                Else
                    tr = g.CornerR : tc = g.CornerC
                End If
            End If
        End Sub

        Private Sub ReleaseGhosts()
            If frightLeft > 0 Then Return
            For Each g As Ghost In ghosts
                If g.State = GhostState.Exiting Then Return ' One at a time through the gate.
            Next
            For Each g As Ghost In ghosts
                If g.State = GhostState.Pen AndAlso stepCount >= g.ReleaseStep Then
                    g.State = GhostState.Exiting
                    Return
                End If
            Next
        End Sub

        ' Same tile, or (after the ghosts move) the player and a ghost swapped tiles head-on.
        Private Function Collide(oldR As Integer, oldC As Integer) As Boolean
            For Each g As Ghost In ghosts
                If g.State = GhostState.Pen Then Continue For
                Dim hit As Boolean = g.R = player.R AndAlso g.C = player.C
                If Not hit Then
                    hit = g.R = oldR AndAlso g.C = oldC AndAlso g.PrevR = player.R AndAlso g.PrevC = player.C
                End If
                If Not hit Then Continue For

                If g.Frightened Then
                    Dim points As Integer = 200 << Math.Min(eatCount, 3)
                    eatCount += 1
                    AddScore(points)
                    g.Frightened = False
                    g.State = GhostState.Pen
                    g.Place(spawnR, spawnC)
                    g.PrevR = spawnR : g.PrevC = spawnC
                    g.ReleaseStep = stepCount + 8
                    sound.Play(SoundEngine.GhostEaten)
                    Continue For
                End If

                gamePhase = Phase.Dying
                sound.Silence()
                sound.Play(SoundEngine.Death)
                phaseUntil = Now + SoundEngine.DurationMs(SoundEngine.Death) + 400
                Return True
            Next
            Return False
        End Function

        Private Sub AddScore(points As Integer)
            score += points
            If score > highScore Then
                highScore = score
                highScoreDirty = True
            End If
        End Sub

        ' --- High score file (shared with the other PC versions) ---

        Private Sub LoadHighScore()
            Try
                ' data\high_score.txt in the project folder, shared by all PC versions.
                highScorePath = Path.GetFullPath(Path.Combine(
                    AppDomain.CurrentDomain.BaseDirectory, "..", "data", "high_score.txt"))
                If File.Exists(highScorePath) Then
                    Dim value As Integer
                    If Integer.TryParse(File.ReadAllText(highScorePath).Trim(), value) Then highScore = value
                End If
            Catch ex As Exception
                highScorePath = Nothing
            End Try
        End Sub

        Private Sub SaveHighScore()
            If Not highScoreDirty OrElse highScorePath Is Nothing Then Return
            Try
                Directory.CreateDirectory(Path.GetDirectoryName(highScorePath))
                File.WriteAllText(highScorePath, highScore.ToString())
                highScoreDirty = False
            Catch ex As Exception
            End Try
        End Sub

        ' --- Input ---

        Protected Overrides Sub OnKeyDown(e As KeyEventArgs)
            Select Case e.KeyCode
                Case Keys.W, Keys.Up : wantDir = 1
                Case Keys.D, Keys.Right : wantDir = 2
                Case Keys.S, Keys.Down : wantDir = 3
                Case Keys.A, Keys.Left : wantDir = 4
                Case Keys.N : NewGame()
                Case Keys.Q, Keys.Escape : Close()
                Case Else
                    MyBase.OnKeyDown(e)
                    Return
            End Select
            e.Handled = True
        End Sub

        Protected Overrides Function IsInputKey(keyData As Keys) As Boolean
            Dim k As Keys = keyData And Keys.KeyCode
            If k = Keys.Up OrElse k = Keys.Down OrElse k = Keys.Left OrElse k = Keys.Right Then Return True
            Return MyBase.IsInputKey(keyData)
        End Function

        Protected Overrides Function ProcessCmdKey(ByRef msg As Message, keyData As Keys) As Boolean
            ' Arrow keys would otherwise move focus instead of reaching OnKeyDown.
            If keyData = Keys.Up OrElse keyData = Keys.Down OrElse keyData = Keys.Left OrElse keyData = Keys.Right Then
                OnKeyDown(New KeyEventArgs(keyData))
                Return True
            End If
            Return MyBase.ProcessCmdKey(msg, keyData)
        End Function

        Protected Overrides Sub OnFormClosed(e As FormClosedEventArgs)
            timer.Stop()
            SaveHighScore()
            sound.Dispose()
            MyBase.OnFormClosed(e)
        End Sub

        ' --- Drawing ---

        Protected Overrides Sub OnPaint(e As PaintEventArgs)
            Dim g As Graphics = e.Graphics
            g.InterpolationMode = InterpolationMode.NearestNeighbor
            g.PixelOffsetMode = PixelOffsetMode.Half
            Dim t As Long = Now

            DrawHud(g)

            ' Walls flash white while the cleared-maze fanfare plays.
            Dim wallColour As Integer = Gfx.LightBlue
            If gamePhase = Phase.Cleared AndAlso ((t \ 250) And 1) = 1 Then wallColour = Gfx.White

            For r As Integer = 0 To Rows - 1
                For c As Integer = 0 To Cols - 1
                    Dim pattern As Byte() = Nothing
                    Dim colour As Integer = Gfx.White
                    Select Case map(r, c)
                        Case WallCell : pattern = Gfx.Wall : colour = wallColour
                        Case DotCell : pattern = Gfx.Dot
                        Case PowerCell
                            pattern = Gfx.Power
                            ' Power pellets blink during play.
                            If gamePhase = Phase.Playing AndAlso ((t \ 200) And 1) = 1 Then pattern = Nothing
                        Case GateCell : pattern = Gfx.Gate
                    End Select
                    If pattern IsNot Nothing Then DrawPattern(g, pattern, colour, c, r)
                Next
            Next

            Dim hideGhosts As Boolean = gamePhase = Phase.Dying OrElse gamePhase = Phase.Cleared OrElse gamePhase = Phase.GameOver
            If Not hideGhosts Then
                For i As Integer = ghosts.Length - 1 To 0 Step -1
                    Dim gh As Ghost = ghosts(i)
                    Dim p As PointF = gh.Position(t)
                    If gh.Frightened Then
                        Dim flash As Boolean = frightLeft <= FlashSteps AndAlso (frightLeft And 1) = 0
                        DrawPattern(g, Gfx.Scared, If(flash, Gfx.White, Gfx.DarkBlue), p.X, p.Y)
                    Else
                        DrawPattern(g, Gfx.Ghost, gh.Colour, p.X, p.Y)
                    End If
                Next
            End If

            If gamePhase <> Phase.GameOver Then
                Dim pp As PointF = player.Position(t)
                Dim sprite As Integer = face
                Dim progress As Single = player.Progress(t)
                If gamePhase = Phase.Dying Then
                    sprite = 0
                ElseIf gamePhase = Phase.Playing AndAlso progress < 1 AndAlso progress >= 0.5F Then
                    sprite = 0
                End If
                DrawPattern(g, Gfx.Player(sprite), Gfx.LightYellow, pp.X, pp.Y)
            End If

            If gamePhase = Phase.Ready Then DrawCentered(g, "READY", Gfx.LightYellow, spawnR + 2)
            If gamePhase = Phase.GameOver Then
                DrawCentered(g, "GAME OVER", Gfx.LightRed, spawnR + 2)
                DrawCentered(g, "N: NEW GAME  Q: QUIT", Gfx.White, spawnR + 4)
            End If
        End Sub

        Private Sub DrawPattern(g As Graphics, pattern As Byte(), colour As Integer, col As Single, row As Single)
            Dim x As Single = BoardX + col * Tile, y As Single = BoardY + row * Tile
            g.DrawImage(Gfx.Pattern(pattern, colour), x, y, Tile, Tile)
        End Sub

        Private Sub DrawHud(g As Graphics)
            Using white As New SolidBrush(Gfx.Palette(Gfx.White)), red As New SolidBrush(Gfx.Palette(Gfx.LightRed))
                g.DrawString("1UP", hudFont, red, Tile, Tile \ 8)
                g.DrawString(score.ToString("00000"), hudFont, white, Tile, Tile - Tile \ 8)
                Dim fmt As New StringFormat With {.Alignment = StringAlignment.Center}
                Dim centre As Single = ClientSize.Width / 2.0F
                g.DrawString("HIGH SCORE", hudFont, red, centre, Tile \ 8, fmt)
                g.DrawString(highScore.ToString("00000"), hudFont, white, centre, Tile - Tile \ 8, fmt)
            End Using
            ' Spare lives along the bottom.
            Dim i As Integer = 0
            While i < lives - 1 AndAlso i < 5
                DrawPattern(g, Gfx.Player(4), Gfx.LightYellow, i * 2, Rows)
                i += 1
            End While
        End Sub

        Private Sub DrawCentered(g As Graphics, text As String, colour As Integer, row As Integer)
            Using brush As New SolidBrush(Gfx.Palette(colour)), back As New SolidBrush(Gfx.Palette(Gfx.Black))
                Dim fmt As New StringFormat With {.Alignment = StringAlignment.Center, .LineAlignment = StringAlignment.Center}
                Dim size As SizeF = g.MeasureString(text, bigFont)
                Dim cx As Single = ClientSize.Width / 2.0F, cy As Single = BoardY + row * Tile + Tile / 2.0F
                g.FillRectangle(back, cx - size.Width / 2 - 4, cy - size.Height / 2, size.Width + 8, size.Height)
                g.DrawString(text, bigFont, brush, cx, cy, fmt)
            End Using
        End Sub
    End Class
End Namespace
