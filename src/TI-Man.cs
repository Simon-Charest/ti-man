// ******************************************************
// TI-Man: Pac-Man Clone for TI-99/4A (Windows C# version)
// ******************************************************
//
// A Windows Forms port of the TI-99/4A game. It uses the same 22-by-17 maze,
// ghost rules, 8x8 patterns, TMS9918A colours and TMS9919-style sound effects
// as the assembly version, and glides the player and ghosts between tiles.
// Written in C# 5 so it builds with the C# compiler that ships with the
// .NET Framework 4.x on Windows (see scripts\run-cs.ps1).

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

namespace TIMan
{
    static class Program
    {
        [DllImport("user32.dll")]
        static extern bool SetProcessDPIAware();

        [STAThread]
        static void Main()
        {
            // Draw at the display's real resolution so the 8x8 patterns stay sharp.
            try { SetProcessDPIAware(); } catch (Exception) { }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new GameForm());
        }
    }

    // ------------------------------------------------------------------
    // TMS9918A palette and 8x8 patterns
    // ------------------------------------------------------------------
    static class Gfx
    {
        // VDP colours 0-15 (0 is transparent).
        public static readonly Color[] Palette =
        {
            Color.Transparent,
            Color.FromArgb(0x00, 0x00, 0x00), Color.FromArgb(0x21, 0xC8, 0x42),
            Color.FromArgb(0x5E, 0xDC, 0x78), Color.FromArgb(0x54, 0x55, 0xED),
            Color.FromArgb(0x7D, 0x76, 0xFC), Color.FromArgb(0xD4, 0x52, 0x4D),
            Color.FromArgb(0x42, 0xEB, 0xF5), Color.FromArgb(0xFC, 0x55, 0x54),
            Color.FromArgb(0xFF, 0x79, 0x78), Color.FromArgb(0xD4, 0xC1, 0x54),
            Color.FromArgb(0xE6, 0xCE, 0x80), Color.FromArgb(0x21, 0xB0, 0x3B),
            Color.FromArgb(0xC9, 0x5B, 0xBA), Color.FromArgb(0xCC, 0xCC, 0xCC),
            Color.FromArgb(0xFF, 0xFF, 0xFF)
        };

        public const int Black = 1, DarkBlue = 4, LightBlue = 5, Cyan = 7,
            LightRed = 9, DarkYellow = 10, LightYellow = 11, Magenta = 13, White = 15;

        public static readonly byte[] Wall = { 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF };
        public static readonly byte[] Dot = { 0x00, 0x00, 0x00, 0x18, 0x18, 0x00, 0x00, 0x00 };
        public static readonly byte[] Power = { 0x00, 0x3C, 0x7E, 0x7E, 0x7E, 0x7E, 0x3C, 0x00 };
        public static readonly byte[] Gate = { 0x00, 0x00, 0x00, 0xFF, 0xFF, 0x00, 0x00, 0x00 };

        // Player: index 0 closed mouth, 1-4 open mouth facing up/right/down/left.
        public static readonly byte[][] Player =
        {
            new byte[] { 0x3C, 0x7E, 0xFF, 0xFF, 0xFF, 0xFF, 0x7E, 0x3C },
            new byte[] { 0x00, 0x62, 0xE3, 0xF7, 0xDF, 0xFF, 0x7E, 0x3C },
            new byte[] { 0x3C, 0x7E, 0xEE, 0xF8, 0xF0, 0xF8, 0x7E, 0x3C },
            new byte[] { 0x3C, 0x7E, 0xFF, 0xDF, 0xF7, 0xE3, 0x62, 0x00 },
            new byte[] { 0x3C, 0x7E, 0x77, 0x1F, 0x0F, 0x1F, 0x7E, 0x3C }
        };
        public static readonly byte[] Ghost = { 0x3C, 0x7E, 0xDB, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF };
        public static readonly byte[] Scared = { 0x3C, 0x7E, 0xFF, 0xDB, 0xFF, 0xA5, 0xDB, 0xFF };

        static readonly Dictionary<Tuple<byte[], int>, Bitmap> cache = new Dictionary<Tuple<byte[], int>, Bitmap>();

        // An 8x8 bitmap of a pattern in one colour on a transparent background.
        public static Bitmap Pattern(byte[] rows, int colour)
        {
            var key = Tuple.Create(rows, colour);
            Bitmap bmp;
            if (cache.TryGetValue(key, out bmp)) return bmp;
            bmp = new Bitmap(8, 8, PixelFormat.Format32bppArgb);
            for (int y = 0; y < 8; y++)
                for (int x = 0; x < 8; x++)
                    if ((rows[y] & (0x80 >> x)) != 0) bmp.SetPixel(x, y, Palette[colour]);
            cache[key] = bmp;
            return bmp;
        }
    }

    // ------------------------------------------------------------------
    // Sound: a two-voice square-wave synthesizer in the style of the TMS9919.
    // Voice 1 plays effects from tables of (divider, ticks) pairs; voice 2 plays
    // the background siren. One tick is 8 ms, as in the assembly version.
    // ------------------------------------------------------------------
    sealed class SoundEngine : IDisposable
    {
        public static readonly int[] Chomp1 = { 1, 215, 2, 256, 2, 304, 2, 362, 2, 430, 2 };
        public static readonly int[] Chomp2 = { 1, 430, 2, 362, 2, 304, 2, 256, 2, 215, 2 };
        public static readonly int[] PowerUp = { 2, 285, 6, 214, 6, 170, 6, 143, 6, 107, 10 };
        public static readonly int[] GhostEaten =
        {
            3, 508, 1, 443, 1, 385, 1, 335, 1, 292, 1, 254, 1, 221, 1, 193, 1, 168, 1,
            146, 1, 127, 1, 111, 1, 96, 1, 84, 1, 73, 1, 64, 1, 64, 8
        };
        public static readonly int[] Death =
        {
            4, 124, 2, 133, 2, 143, 2, 154, 2, 165, 2, 178, 2,
            141, 2, 152, 2, 163, 2, 175, 2, 188, 2, 202, 2,
            160, 2, 172, 2, 185, 2, 199, 2, 213, 2, 229, 2,
            182, 2, 196, 2, 210, 2, 226, 2, 243, 2, 261, 2,
            207, 2, 223, 2, 239, 2, 257, 2, 276, 2, 296, 2,
            236, 2, 253, 2, 272, 2, 292, 2, 313, 2, 336, 2,
            268, 2, 287, 2, 309, 2, 331, 2, 356, 2, 382, 2,
            304, 2, 327, 2, 351, 2, 377, 2, 405, 2, 434, 2,
            0, 10, 621, 10, 0, 6, 746, 16
        };
        public static readonly int[] Start =
        {
            4, 214, 18, 170, 18, 143, 18, 107, 36, 0, 4, 143, 18, 127, 18, 113, 18, 107, 54
        };
        public static readonly int[] Clear = { 4, 170, 14, 143, 14, 107, 14, 85, 14, 107, 60 };
        public static readonly int[] GameOver = { 4, 427, 38, 570, 38, 854, 88 };

        public const int TickMs = 8;
        public const int SirenOff = 0, SirenNormal = 1, SirenFright = 2;

        // Length of an effect in milliseconds.
        public static int DurationMs(int[] fx)
        {
            int ticks = 0;
            for (int i = 2; i < fx.Length; i += 2) ticks += fx[i];
            return ticks * TickMs;
        }

        const int Rate = 22050;
        const int TickSamples = Rate * TickMs / 1000;
        const int BufferSamples = 1024;
        const int BufferCount = 4;
        const double Clock = 111861.0;

        readonly object sync = new object();
        int[] fx;
        int fxIndex, fxLeft, fxPriority;
        double fxFreq;
        int siren;
        int sirenPhase;
        double sirenFreq;
        double phase1, phase2;
        int sampleInTick;

        IntPtr wave = IntPtr.Zero;
        IntPtr[] headers, data;
        Thread thread;
        volatile bool running;

        public SoundEngine()
        {
            try { Open(); }
            catch (Exception) { wave = IntPtr.Zero; }
        }

        // Start an effect unless a higher-priority one is still playing.
        public void Play(int[] effect)
        {
            lock (sync)
            {
                if (fx != null && effect[0] < fxPriority) return;
                fx = effect;
                fxPriority = effect[0];
                fxIndex = 1;
                fxLeft = 0;
                fxFreq = 0;
            }
        }

        public void SetSiren(int mode)
        {
            lock (sync) siren = mode;
        }

        public void Silence()
        {
            lock (sync)
            {
                fx = null;
                fxFreq = 0;
                siren = SirenOff;
            }
        }

        // Advance the effect and siren by one 8 ms tick (called with sync held).
        void Tick()
        {
            if (fx != null)
            {
                if (--fxLeft <= 0)
                {
                    if (fxIndex >= fx.Length)
                    {
                        fx = null;
                        fxFreq = 0;
                    }
                    else
                    {
                        int divider = fx[fxIndex];
                        fxLeft = fx[fxIndex + 1];
                        fxIndex += 2;
                        fxFreq = divider == 0 ? 0 : Clock / divider;
                    }
                }
            }

            // Long effects (start, death, clear, game over) play with the siren muted.
            bool muted = fx != null && fxPriority >= 4;
            if (siren == SirenOff || muted)
            {
                sirenFreq = 0;
                return;
            }
            sirenPhase++;
            int divider2;
            if (siren == SirenFright)
            {
                divider2 = 320 - ((sirenPhase & 7) << 4);
            }
            else
            {
                int r = (sirenPhase >> 1) & 31;
                if (r >= 16) r = 31 - r;
                divider2 = 190 - (r << 2);
            }
            sirenFreq = Clock / divider2;
        }

        void Fill(short[] buffer)
        {
            lock (sync)
            {
                for (int i = 0; i < buffer.Length; i++)
                {
                    if (sampleInTick == 0) Tick();
                    if (++sampleInTick >= TickSamples) sampleInTick = 0;
                    double s = 0;
                    if (fxFreq > 0)
                    {
                        s += phase1 < 0.5 ? 0.16 : -0.16;
                        phase1 += fxFreq / Rate;
                        if (phase1 >= 1) phase1 -= 1;
                    }
                    if (sirenFreq > 0)
                    {
                        s += phase2 < 0.5 ? 0.05 : -0.05;
                        phase2 += sirenFreq / Rate;
                        if (phase2 >= 1) phase2 -= 1;
                    }
                    buffer[i] = (short)(s * 32767);
                }
            }
        }

        // --- winmm waveOut plumbing ---

        [StructLayout(LayoutKind.Sequential, Pack = 2)]
        struct WaveFormat
        {
            public ushort FormatTag, Channels;
            public int SamplesPerSec, AvgBytesPerSec;
            public ushort BlockAlign, BitsPerSample, Size;
        }

        [DllImport("winmm.dll")]
        static extern int waveOutOpen(out IntPtr hwo, int device, ref WaveFormat format,
            IntPtr callback, IntPtr instance, int flags);
        [DllImport("winmm.dll")]
        static extern int waveOutPrepareHeader(IntPtr hwo, IntPtr header, int size);
        [DllImport("winmm.dll")]
        static extern int waveOutUnprepareHeader(IntPtr hwo, IntPtr header, int size);
        [DllImport("winmm.dll")]
        static extern int waveOutWrite(IntPtr hwo, IntPtr header, int size);
        [DllImport("winmm.dll")]
        static extern int waveOutReset(IntPtr hwo);
        [DllImport("winmm.dll")]
        static extern int waveOutClose(IntPtr hwo);

        // WAVEHDR is read and written by offset so it works in 32- and 64-bit processes.
        static int HeaderSize { get { return 4 * IntPtr.Size + 16; } }
        static int FlagsOffset { get { return 2 * IntPtr.Size + 8; } }
        const int WhdrDone = 1;

        void Open()
        {
            var format = new WaveFormat
            {
                FormatTag = 1, Channels = 1, SamplesPerSec = Rate,
                AvgBytesPerSec = Rate * 2, BlockAlign = 2, BitsPerSample = 16, Size = 0
            };
            if (waveOutOpen(out wave, -1, ref format, IntPtr.Zero, IntPtr.Zero, 0) != 0)
            {
                wave = IntPtr.Zero;
                return;
            }
            headers = new IntPtr[BufferCount];
            data = new IntPtr[BufferCount];
            for (int i = 0; i < BufferCount; i++)
            {
                data[i] = Marshal.AllocHGlobal(BufferSamples * 2);
                headers[i] = Marshal.AllocHGlobal(HeaderSize);
                for (int b = 0; b < HeaderSize; b++) Marshal.WriteByte(headers[i], b, 0);
                Marshal.WriteIntPtr(headers[i], 0, data[i]);
                Marshal.WriteInt32(headers[i], IntPtr.Size, BufferSamples * 2);
                waveOutPrepareHeader(wave, headers[i], HeaderSize);
                Marshal.WriteInt32(headers[i], FlagsOffset,
                    Marshal.ReadInt32(headers[i], FlagsOffset) | WhdrDone);
            }
            running = true;
            thread = new Thread(Pump) { IsBackground = true, Name = "TI-Man sound" };
            thread.Start();
        }

        void Pump()
        {
            var buffer = new short[BufferSamples];
            while (running)
            {
                bool wrote = false;
                for (int i = 0; i < BufferCount; i++)
                {
                    int flags = Marshal.ReadInt32(headers[i], FlagsOffset);
                    if ((flags & WhdrDone) == 0) continue;
                    Fill(buffer);
                    Marshal.Copy(buffer, 0, data[i], BufferSamples);
                    Marshal.WriteInt32(headers[i], FlagsOffset, flags & ~WhdrDone);
                    waveOutWrite(wave, headers[i], HeaderSize);
                    wrote = true;
                }
                if (!wrote) Thread.Sleep(4);
            }
        }

        public void Dispose()
        {
            if (wave == IntPtr.Zero) return;
            running = false;
            if (thread != null) thread.Join(500);
            waveOutReset(wave);
            for (int i = 0; i < BufferCount; i++)
            {
                waveOutUnprepareHeader(wave, headers[i], HeaderSize);
                Marshal.FreeHGlobal(headers[i]);
                Marshal.FreeHGlobal(data[i]);
            }
            waveOutClose(wave);
            wave = IntPtr.Zero;
        }
    }

    // ------------------------------------------------------------------
    // Joystick through winmm: the first connected game controller.
    // ------------------------------------------------------------------
    static class Joystick
    {
        [StructLayout(LayoutKind.Sequential)]
        struct JoyInfoEx
        {
            public int Size, Flags, X, Y, Z, R, U, V, Buttons, ButtonNumber, Pov, Reserved1, Reserved2;
        }

        [DllImport("winmm.dll")]
        static extern int joyGetPosEx(int id, ref JoyInfoEx info);

        static int device = -1;
        static long nextScan;

        // Returns a direction (1 up, 2 right, 3 down, 4 left, 0 none) and the fire button.
        public static int Read(out bool fire)
        {
            fire = false;
            long now = Environment.TickCount;
            var info = new JoyInfoEx { Size = Marshal.SizeOf(typeof(JoyInfoEx)), Flags = 0xFF };
            if (device < 0)
            {
                if (now < nextScan) return 0;
                nextScan = now + 2000;
                for (int id = 0; id < 16; id++)
                {
                    if (joyGetPosEx(id, ref info) == 0) { device = id; break; }
                }
                if (device < 0) return 0;
            }
            if (joyGetPosEx(device, ref info) != 0)
            {
                device = -1;
                return 0;
            }
            fire = (info.Buttons & 1) != 0;
            if (info.Pov >= 0 && info.Pov < 36000)
            {
                if (info.Pov == 0) return 1;
                if (info.Pov == 9000) return 2;
                if (info.Pov == 18000) return 3;
                if (info.Pov == 27000) return 4;
                return 0;
            }
            bool left = info.X < 16384, right = info.X > 49152;
            bool up = info.Y < 16384, down = info.Y > 49152;
            int count = (left ? 1 : 0) + (right ? 1 : 0) + (up ? 1 : 0) + (down ? 1 : 0);
            if (count != 1) return 0; // Diagonals leave the direction unchanged.
            if (up) return 1;
            if (right) return 2;
            if (down) return 3;
            return 4;
        }
    }

    // ------------------------------------------------------------------
    // Actors
    // ------------------------------------------------------------------
    class Actor
    {
        public int R, C, Dir;
        public float FromR, FromC;
        public long MoveStart;
        public int MoveMs = 1;

        public void Place(int r, int c)
        {
            R = r; C = c; FromR = r; FromC = c; MoveStart = 0;
        }

        public void MoveTo(int r, int c, long now, int ms)
        {
            FromR = R; FromC = C;
            if (Math.Abs(c - C) > 1) FromC = c; // The tunnel wraps without gliding across the screen.
            R = r; C = c; MoveStart = now; MoveMs = ms;
        }

        public float Progress(long now)
        {
            float t = (now - MoveStart) / (float)MoveMs;
            return t < 0 ? 0 : t > 1 ? 1 : t;
        }

        public PointF Position(long now)
        {
            float t = Progress(now);
            return new PointF(FromC + (C - FromC) * t, FromR + (R - FromR) * t);
        }
    }

    enum GhostState { Pen, Exiting, Active }

    class Ghost : Actor
    {
        public int Colour, CornerR, CornerC;
        public GhostState State;
        public bool Frightened;
        public int ReleaseStep;
        public int PrevR, PrevC;
    }

    enum Phase { Ready, Playing, Dying, Cleared, GameOver }

    // ------------------------------------------------------------------
    // The game
    // ------------------------------------------------------------------
    sealed class GameForm : Form
    {
        const int Rows = 22, Cols = 17;
        // Each TI pixel is drawn as a PixelScale-by-PixelScale block: 3 at 100% display scaling.
        static readonly int PixelScale = DisplayScale();
        static readonly int Tile = 8 * PixelScale;
        static readonly int BoardX = Tile, BoardY = 2 * Tile;
        const int StepMs = 140;
        const int FrightSteps = 40, FlashSteps = 10;
        const int Empty = 0, WallCell = 1, DotCell = 2, PowerCell = 3, GateCell = 4;

        static readonly string[] Maze =
        {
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
        };

        // Up, right, down, left; ghosts break ties in up/left/down/right order.
        static readonly int[] DR = { 0, -1, 0, 1, 0 };
        static readonly int[] DC = { 0, 0, 1, 0, -1 };
        static readonly int[] TieOrder = { 1, 4, 3, 2 };
        // Scatter/chase phase lengths in steps; even phases scatter, then chase forever.
        static readonly int[] PhaseSteps = { 20, 60, 20, 60, 15, 60, 15 };

        readonly int[,] map = new int[Rows, Cols];
        readonly Actor player = new Actor();
        readonly Ghost[] ghosts = new Ghost[4];
        readonly Random random = new Random();
        readonly Stopwatch clock = Stopwatch.StartNew();
        readonly SoundEngine sound = new SoundEngine();
        readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
        readonly Font hudFont = new Font("Consolas", Tile * 0.6f, FontStyle.Bold, GraphicsUnit.Pixel);
        readonly Font bigFont = new Font("Consolas", Tile * 0.85f, FontStyle.Bold, GraphicsUnit.Pixel);

        static int DisplayScale()
        {
            using (Graphics g = Graphics.FromHwnd(IntPtr.Zero))
            {
                return Math.Max(1, (int)Math.Round(3 * g.DpiY / 96f));
            }
        }

        int startR, startC, spawnR, spawnC;
        int score, highScore, lives, remaining;
        int wantDir, face = 2, step, frightLeft, eatCount, modeIndex, modeLeft;
        bool chompToggle, joyFireWasDown, highScoreDirty;
        Phase phase;
        long phaseUntil, nextStep;
        string highScorePath;

        public GameForm()
        {
            Text = "TI-Man";
            BackColor = Gfx.Palette[Gfx.Black];
            ClientSize = new Size((Cols + 2) * Tile, (Rows + 3) * Tile);
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            DoubleBuffered = true;
            KeyPreview = true;

            int[] colours = { Gfx.LightRed, Gfx.Magenta, Gfx.Cyan, Gfx.DarkYellow };
            int[,] corners = { { 0, 16 }, { 0, 0 }, { 21, 16 }, { 21, 0 } };
            for (int i = 0; i < 4; i++)
            {
                ghosts[i] = new Ghost { Colour = colours[i], CornerR = corners[i, 0], CornerC = corners[i, 1] };
            }

            LoadHighScore();
            NewGame();

            timer.Interval = 10;
            timer.Tick += delegate { Frame(); };
            timer.Start();
        }

        long Now { get { return clock.ElapsedMilliseconds; } }

        // --- Setup ---

        void NewGame()
        {
            score = 0;
            lives = 3;
            LoadMaze();
            ResetActors();
            StartReady(SoundEngine.Start);
        }

        void LoadMaze()
        {
            remaining = 0;
            for (int r = 0; r < Rows; r++)
            {
                for (int c = 0; c < Cols; c++)
                {
                    char ch = Maze[r][c];
                    int cell = Empty;
                    if (ch == '#') cell = WallCell;
                    else if (ch == '.') cell = DotCell;
                    else if (ch == 'o') cell = PowerCell;
                    else if (ch == '-') cell = GateCell;
                    else if (ch == 'T') { startR = r; startC = c; }
                    else if (ch == 'G') { spawnR = r; spawnC = c; }
                    if (cell == DotCell || cell == PowerCell) remaining++;
                    map[r, c] = cell;
                }
            }
        }

        void ResetActors()
        {
            player.Place(startR, startC);
            player.Dir = 0;
            wantDir = 0;
            face = 2;
            step = 0;
            frightLeft = 0;
            eatCount = 0;
            modeIndex = 0;
            modeLeft = PhaseSteps[0];
            for (int i = 0; i < 4; i++)
            {
                Ghost g = ghosts[i];
                g.Place(spawnR, spawnC);
                g.PrevR = spawnR; g.PrevC = spawnC;
                g.Dir = 1;
                g.State = GhostState.Pen;
                g.Frightened = false;
                g.ReleaseStep = i * 8;
            }
        }

        void StartReady(int[] jingle)
        {
            phase = Phase.Ready;
            sound.Silence();
            int ms = 1200;
            if (jingle != null)
            {
                sound.Play(jingle);
                ms = SoundEngine.DurationMs(jingle) + 150;
            }
            phaseUntil = Now + ms;
        }

        // --- Main loop ---

        void Frame()
        {
            long now = Now;
            bool fire;
            int joy = Joystick.Read(out fire);
            if (joy != 0) wantDir = joy;
            if (fire && !joyFireWasDown && phase == Phase.GameOver) NewGame();
            joyFireWasDown = fire;

            switch (phase)
            {
                case Phase.Ready:
                    if (now >= phaseUntil)
                    {
                        phase = Phase.Playing;
                        nextStep = now;
                        sound.SetSiren(SoundEngine.SirenNormal);
                    }
                    break;
                case Phase.Playing:
                    // Catch up at most a few steps if the window was busy.
                    for (int n = 0; n < 3 && phase == Phase.Playing && now >= nextStep; n++)
                    {
                        nextStep += StepMs;
                        Step(nextStep - StepMs);
                    }
                    if (now >= nextStep) nextStep = now + StepMs;
                    break;
                case Phase.Dying:
                    if (now >= phaseUntil)
                    {
                        lives--;
                        if (lives <= 0)
                        {
                            phase = Phase.GameOver;
                            sound.Silence();
                            sound.Play(SoundEngine.GameOver);
                            SaveHighScore();
                        }
                        else
                        {
                            ResetActors();
                            StartReady(null);
                        }
                    }
                    break;
                case Phase.Cleared:
                    if (now >= phaseUntil)
                    {
                        LoadMaze();
                        ResetActors();
                        StartReady(null);
                    }
                    break;
            }
            Invalidate();
        }

        void Step(long now)
        {
            step++;
            UpdateMode();
            if (frightLeft > 0 && --frightLeft == 0)
            {
                foreach (Ghost g in ghosts) g.Frightened = false;
                sound.SetSiren(SoundEngine.SirenNormal);
            }

            int oldR = player.R, oldC = player.C;
            MovePlayer(now);
            if (Collide(-1, -1)) return;
            MoveGhosts(now);
            if (Collide(oldR, oldC)) return;
            ReleaseGhosts(now);

            if (remaining == 0)
            {
                phase = Phase.Cleared;
                sound.Silence();
                sound.Play(SoundEngine.Clear);
                phaseUntil = Now + SoundEngine.DurationMs(SoundEngine.Clear) + 600;
            }
        }

        void UpdateMode()
        {
            if (modeIndex >= PhaseSteps.Length) return;
            if (--modeLeft > 0) return;
            modeIndex++;
            if (modeIndex < PhaseSteps.Length) modeLeft = PhaseSteps[modeIndex];
            // Ghosts reverse when the phase changes.
            foreach (Ghost g in ghosts)
            {
                if (g.State == GhostState.Active && !g.Frightened) g.Dir = Reverse(g.Dir);
            }
        }

        bool Scatter { get { return modeIndex < PhaseSteps.Length && modeIndex % 2 == 0; } }

        static int Reverse(int dir) { return dir == 0 ? 0 : ((dir + 1) % 4) + 1; }

        static int WrapCol(int c) { return c < 0 ? Cols - 1 : c >= Cols ? 0 : c; }

        int Cell(int r, int c)
        {
            if (r < 0 || r >= Rows) return WallCell;
            return map[r, WrapCol(c)];
        }

        bool PlayerOpen(int r, int c)
        {
            int cell = Cell(r, c);
            return cell != WallCell && cell != GateCell;
        }

        void MovePlayer(long now)
        {
            if (wantDir != 0 && PlayerOpen(player.R + DR[wantDir], player.C + DC[wantDir]))
                player.Dir = wantDir;
            int d = player.Dir;
            if (d == 0) return;
            int r = player.R + DR[d], c = WrapCol(player.C + DC[d]);
            if (!PlayerOpen(r, c)) return;
            player.MoveTo(r, c, now, StepMs);
            face = d;

            int cell = map[r, c];
            if (cell == DotCell)
            {
                map[r, c] = Empty;
                remaining--;
                AddScore(10);
                chompToggle = !chompToggle;
                sound.Play(chompToggle ? SoundEngine.Chomp1 : SoundEngine.Chomp2);
            }
            else if (cell == PowerCell)
            {
                map[r, c] = Empty;
                remaining--;
                AddScore(50);
                frightLeft = FrightSteps;
                eatCount = 0;
                foreach (Ghost g in ghosts)
                {
                    if (g.State == GhostState.Pen) continue;
                    g.Frightened = true;
                    g.Dir = Reverse(g.Dir);
                }
                sound.Play(SoundEngine.PowerUp);
                sound.SetSiren(SoundEngine.SirenFright);
            }
        }

        void MoveGhosts(long now)
        {
            foreach (Ghost g in ghosts)
            {
                g.PrevR = g.R; g.PrevC = g.C;
                if (g.State == GhostState.Pen) continue;
                if (g.State == GhostState.Exiting)
                {
                    g.MoveTo(g.R - 1, g.C, now, StepMs);
                    if (g.R < spawnR - 1)
                    {
                        g.State = GhostState.Active;
                        g.Dir = 4;
                    }
                    continue;
                }
                // Frightened ghosts move at half speed.
                if (g.Frightened && (step & 1) == 1) continue;

                int tr, tc;
                Target(g, out tr, out tc);
                int best = 0, bestDist = int.MaxValue;
                int back = Reverse(g.Dir);
                for (int pass = 0; pass < 2 && best == 0; pass++)
                {
                    foreach (int d in TieOrder)
                    {
                        if (pass == 0 && d == back) continue;
                        int r = g.R + DR[d], c = WrapCol(g.C + DC[d]);
                        int cell = Cell(r, c);
                        if (cell == WallCell || cell == GateCell) continue;
                        int dr = tr - r, dc = tc - c;
                        int dist = dr * dr + dc * dc;
                        if (dist < bestDist) { bestDist = dist; best = d; }
                    }
                }
                if (best == 0) continue;
                g.Dir = best;
                g.MoveTo(g.R + DR[best], WrapCol(g.C + DC[best]), now, g.Frightened ? 2 * StepMs : StepMs);
            }
        }

        void Target(Ghost g, out int tr, out int tc)
        {
            if (g.Frightened)
            {
                tr = random.Next(Rows);
                tc = random.Next(Cols);
                return;
            }
            if (Scatter)
            {
                tr = g.CornerR; tc = g.CornerC;
                return;
            }
            int d = player.Dir == 0 ? face : player.Dir;
            int pr = player.R, pc = player.C;
            if (g == ghosts[0])
            {
                tr = pr; tc = pc; // Red chases the player.
            }
            else if (g == ghosts[1])
            {
                tr = pr + 4 * DR[d]; tc = pc + 4 * DC[d]; // Pink aims four tiles ahead.
            }
            else if (g == ghosts[2])
            {
                // Cyan reflects the red ghost across a point two tiles ahead.
                int ar = pr + 2 * DR[d], ac = pc + 2 * DC[d];
                tr = 2 * ar - ghosts[0].R; tc = 2 * ac - ghosts[0].C;
            }
            else
            {
                // Orange chases from far away and retreats to its corner when close.
                int dr = pr - g.R, dc = pc - g.C;
                if (dr * dr + dc * dc > 64) { tr = pr; tc = pc; }
                else { tr = g.CornerR; tc = g.CornerC; }
            }
        }

        void ReleaseGhosts(long now)
        {
            if (frightLeft > 0) return;
            foreach (Ghost g in ghosts)
            {
                if (g.State == GhostState.Exiting) return; // One at a time through the gate.
            }
            foreach (Ghost g in ghosts)
            {
                if (g.State == GhostState.Pen && step >= g.ReleaseStep)
                {
                    g.State = GhostState.Exiting;
                    return;
                }
            }
        }

        // Same tile, or (after the ghosts move) the player and a ghost swapped tiles head-on.
        bool Collide(int oldR, int oldC)
        {
            foreach (Ghost g in ghosts)
            {
                if (g.State == GhostState.Pen) continue;
                bool hit = g.R == player.R && g.C == player.C;
                if (!hit)
                    hit = g.R == oldR && g.C == oldC && g.PrevR == player.R && g.PrevC == player.C;
                if (!hit) continue;

                if (g.Frightened)
                {
                    int points = 200 << Math.Min(eatCount, 3);
                    eatCount++;
                    AddScore(points);
                    g.Frightened = false;
                    g.State = GhostState.Pen;
                    g.Place(spawnR, spawnC);
                    g.PrevR = spawnR; g.PrevC = spawnC;
                    g.ReleaseStep = step + 8;
                    sound.Play(SoundEngine.GhostEaten);
                    continue;
                }

                phase = Phase.Dying;
                sound.Silence();
                sound.Play(SoundEngine.Death);
                phaseUntil = Now + SoundEngine.DurationMs(SoundEngine.Death) + 400;
                return true;
            }
            return false;
        }

        void AddScore(int points)
        {
            score += points;
            if (score > highScore)
            {
                highScore = score;
                highScoreDirty = true;
            }
        }

        // --- High score file ---

        void LoadHighScore()
        {
            try
            {
                // data\high_score.txt in the project folder, shared by all PC versions.
                highScorePath = Path.GetFullPath(Path.Combine(
                    AppDomain.CurrentDomain.BaseDirectory, "..", "data", "high_score.txt"));
                if (File.Exists(highScorePath))
                {
                    int value;
                    if (int.TryParse(File.ReadAllText(highScorePath).Trim(), out value)) highScore = value;
                }
            }
            catch (Exception)
            {
                highScorePath = null;
            }
        }

        void SaveHighScore()
        {
            if (!highScoreDirty || highScorePath == null) return;
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(highScorePath));
                File.WriteAllText(highScorePath, highScore.ToString());
                highScoreDirty = false;
            }
            catch (Exception)
            {
            }
        }

        // --- Input ---

        protected override void OnKeyDown(KeyEventArgs e)
        {
            switch (e.KeyCode)
            {
                case Keys.W: case Keys.Up: wantDir = 1; break;
                case Keys.D: case Keys.Right: wantDir = 2; break;
                case Keys.S: case Keys.Down: wantDir = 3; break;
                case Keys.A: case Keys.Left: wantDir = 4; break;
                case Keys.N: NewGame(); break;
                case Keys.Q: case Keys.Escape: Close(); break;
                default: base.OnKeyDown(e); return;
            }
            e.Handled = true;
        }

        protected override bool IsInputKey(Keys keyData)
        {
            Keys k = keyData & Keys.KeyCode;
            if (k == Keys.Up || k == Keys.Down || k == Keys.Left || k == Keys.Right) return true;
            return base.IsInputKey(keyData);
        }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            // Arrow keys would otherwise move focus instead of reaching OnKeyDown.
            if (keyData == Keys.Up || keyData == Keys.Down || keyData == Keys.Left || keyData == Keys.Right)
            {
                OnKeyDown(new KeyEventArgs(keyData));
                return true;
            }
            return base.ProcessCmdKey(ref msg, keyData);
        }

        protected override void OnFormClosed(FormClosedEventArgs e)
        {
            timer.Stop();
            SaveHighScore();
            sound.Dispose();
            base.OnFormClosed(e);
        }

        // --- Drawing ---

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.InterpolationMode = InterpolationMode.NearestNeighbor;
            g.PixelOffsetMode = PixelOffsetMode.Half;
            long now = Now;

            DrawHud(g);

            // Walls flash white while the cleared-maze fanfare plays.
            int wallColour = Gfx.LightBlue;
            if (phase == Phase.Cleared && ((now / 250) & 1) == 1) wallColour = Gfx.White;

            for (int r = 0; r < Rows; r++)
            {
                for (int c = 0; c < Cols; c++)
                {
                    byte[] pattern = null;
                    int colour = Gfx.White;
                    switch (map[r, c])
                    {
                        case WallCell: pattern = Gfx.Wall; colour = wallColour; break;
                        case DotCell: pattern = Gfx.Dot; break;
                        case PowerCell:
                            pattern = Gfx.Power;
                            // Power pellets blink during play.
                            if (phase == Phase.Playing && ((now / 200) & 1) == 1) pattern = null;
                            break;
                        case GateCell: pattern = Gfx.Gate; break;
                    }
                    if (pattern != null) DrawPattern(g, pattern, colour, c, r);
                }
            }

            bool hideGhosts = phase == Phase.Dying || phase == Phase.Cleared || phase == Phase.GameOver;
            if (!hideGhosts)
            {
                for (int i = ghosts.Length - 1; i >= 0; i--)
                {
                    Ghost gh = ghosts[i];
                    PointF p = gh.Position(now);
                    if (gh.Frightened)
                    {
                        bool flash = frightLeft <= FlashSteps && (frightLeft & 1) == 0;
                        DrawPattern(g, Gfx.Scared, flash ? Gfx.White : Gfx.DarkBlue, p.X, p.Y);
                    }
                    else
                    {
                        DrawPattern(g, Gfx.Ghost, gh.Colour, p.X, p.Y);
                    }
                }
            }

            if (phase != Phase.GameOver)
            {
                PointF pp = player.Position(now);
                int frame = face;
                if (phase == Phase.Dying) frame = 0;
                else if (phase == Phase.Playing && player.Progress(now) < 1 && player.Progress(now) >= 0.5f) frame = 0;
                DrawPattern(g, Gfx.Player[frame], Gfx.LightYellow, pp.X, pp.Y);
            }

            if (phase == Phase.Ready) DrawCentered(g, "READY", Gfx.LightYellow, spawnR + 2);
            if (phase == Phase.GameOver)
            {
                DrawCentered(g, "GAME OVER", Gfx.LightRed, spawnR + 2);
                DrawCentered(g, "N: NEW GAME  Q: QUIT", Gfx.White, spawnR + 4);
            }
        }

        void DrawPattern(Graphics g, byte[] pattern, int colour, float col, float row)
        {
            float x = BoardX + col * Tile, y = BoardY + row * Tile;
            g.DrawImage(Gfx.Pattern(pattern, colour), x, y, Tile, Tile);
        }

        void DrawHud(Graphics g)
        {
            using (var white = new SolidBrush(Gfx.Palette[Gfx.White]))
            using (var red = new SolidBrush(Gfx.Palette[Gfx.LightRed]))
            {
                g.DrawString("1UP", hudFont, red, Tile, Tile / 8);
                g.DrawString(score.ToString("00000"), hudFont, white, Tile, Tile - Tile / 8);
                var fmt = new StringFormat { Alignment = StringAlignment.Center };
                float centre = ClientSize.Width / 2f;
                g.DrawString("HIGH SCORE", hudFont, red, centre, Tile / 8, fmt);
                g.DrawString(highScore.ToString("00000"), hudFont, white, centre, Tile - Tile / 8, fmt);
            }
            // Spare lives along the bottom.
            for (int i = 0; i < lives - 1 && i < 5; i++)
            {
                DrawPattern(g, Gfx.Player[4], Gfx.LightYellow, i * 2, Rows);
            }
        }

        void DrawCentered(Graphics g, string text, int colour, int row)
        {
            using (var brush = new SolidBrush(Gfx.Palette[colour]))
            using (var back = new SolidBrush(Gfx.Palette[Gfx.Black]))
            {
                var fmt = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center };
                SizeF size = g.MeasureString(text, bigFont);
                float cx = ClientSize.Width / 2f, cy = BoardY + row * Tile + Tile / 2f;
                g.FillRectangle(back, cx - size.Width / 2 - 4, cy - size.Height / 2, size.Width + 8, size.Height);
                g.DrawString(text, bigFont, brush, cx, cy, fmt);
            }
        }
    }
}
