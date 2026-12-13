// ********************************************************
// TI-Man: Pac-Man Clone for TI-99/4A (Java version)
// ********************************************************
//
// A Java port of the TI-99/4A game. It uses the same 22-by-17 maze, ghost
// rules, 8x8 patterns, TMS9918A colours and TMS9919-style sound effects as the
// other versions, and glides the player and ghosts between tiles. Only the
// standard library: Swing for the window, javax.sound.sampled for sound.
//
// Build: scripts\run-java.ps1   (or run directly: java src/TI-Man.java)
// Keys:  W A S D or arrow keys move, N new game, Q or Esc quit.

import java.awt.Color;
import java.awt.Dimension;
import java.awt.Font;
import java.awt.FontMetrics;
import java.awt.Graphics;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.event.KeyAdapter;
import java.awt.event.KeyEvent;
import java.awt.event.WindowAdapter;
import java.awt.event.WindowEvent;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.IdentityHashMap;
import java.util.Map;
import java.util.Random;
import javax.sound.sampled.AudioFormat;
import javax.sound.sampled.AudioSystem;
import javax.sound.sampled.SourceDataLine;
import javax.swing.JFrame;
import javax.swing.JPanel;
import javax.swing.SwingUtilities;
import javax.swing.Timer;

final class TIMan extends JPanel {
    private static final long serialVersionUID = 1L;

    // ------------------------------------------------------------------
    // TMS9918A palette and 8x8 patterns
    // ------------------------------------------------------------------

    static final int[] PALETTE = {
        0x000000, 0x000000, 0x21C842, 0x5EDC78, 0x5455ED, 0x7D76FC, 0xD4524D, 0x42EBF5,
        0xFC5554, 0xFF7978, 0xD4C154, 0xE6CE80, 0x21B03B, 0xC95BBA, 0xCCCCCC, 0xFFFFFF,
    };
    static final int BLACK = 1, DARK_BLUE = 4, LIGHT_BLUE = 5, CYAN = 7;
    static final int LIGHT_RED = 9, DARK_YELLOW = 10, LIGHT_YELLOW = 11, MAGENTA = 13, WHITE = 15;

    static final int[] WALL = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};
    static final int[] DOT = {0x00, 0x00, 0x00, 0x18, 0x18, 0x00, 0x00, 0x00};
    static final int[] POWER = {0x00, 0x3C, 0x7E, 0x7E, 0x7E, 0x7E, 0x3C, 0x00};
    static final int[] GATE = {0x00, 0x00, 0x00, 0xFF, 0xFF, 0x00, 0x00, 0x00};
    // Player: index 0 closed mouth, 1-4 open mouth facing up/right/down/left.
    static final int[][] PLAYER = {
        {0x3C, 0x7E, 0xFF, 0xFF, 0xFF, 0xFF, 0x7E, 0x3C},
        {0x00, 0x62, 0xE3, 0xF7, 0xDF, 0xFF, 0x7E, 0x3C},
        {0x3C, 0x7E, 0xEE, 0xF8, 0xF0, 0xF8, 0x7E, 0x3C},
        {0x3C, 0x7E, 0xFF, 0xDF, 0xF7, 0xE3, 0x62, 0x00},
        {0x3C, 0x7E, 0x77, 0x1F, 0x0F, 0x1F, 0x7E, 0x3C},
    };
    static final int[] GHOST = {0x3C, 0x7E, 0xDB, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};
    static final int[] SCARED = {0x3C, 0x7E, 0xFF, 0xDB, 0xFF, 0xA5, 0xDB, 0xFF};

    // ------------------------------------------------------------------
    // Maze and rules
    // ------------------------------------------------------------------

    static final String[] MAZE = {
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
        "#################",
    };
    static final int ROWS = MAZE.length, COLS = MAZE[0].length();
    static final int EMPTY = 0, WALL_CELL = 1, DOT_CELL = 2, POWER_CELL = 3, GATE_CELL = 4;

    static final int STEP_MS = 140;
    static final int FRIGHT_STEPS = 40, FLASH_STEPS = 10;
    // Up, right, down, left; ghosts break ties in up/left/down/right order.
    static final int[] DR = {0, -1, 0, 1, 0};
    static final int[] DC = {0, 0, 1, 0, -1};
    static final int[] TIE_ORDER = {1, 4, 3, 2};
    // Scatter/chase phase lengths in steps; even phases scatter, then chase forever.
    static final int[] PHASE_STEPS = {20, 60, 20, 60, 15, 60, 15};

    static final int READY = 0, PLAYING = 1, DYING = 2, CLEARED = 3, GAME_OVER = 4;
    static final int PEN = 0, EXITING = 1, ACTIVE = 2;

    // ------------------------------------------------------------------
    // Sound: effect tables of (divider, ticks) pairs after a priority, as in
    // the assembly version. Frequency = 111861 / divider; one tick is 8 ms.
    // ------------------------------------------------------------------

    static final int[] CHOMP1 = {1, 215, 2, 256, 2, 304, 2, 362, 2, 430, 2};
    static final int[] CHOMP2 = {1, 430, 2, 362, 2, 304, 2, 256, 2, 215, 2};
    static final int[] POWER_UP = {2, 285, 6, 214, 6, 170, 6, 143, 6, 107, 10};
    static final int[] GHOST_EATEN = {3, 508, 1, 443, 1, 385, 1, 335, 1, 292, 1, 254, 1, 221, 1, 193, 1,
        168, 1, 146, 1, 127, 1, 111, 1, 96, 1, 84, 1, 73, 1, 64, 1, 64, 8};
    static final int[] DEATH = {4,
        124, 2, 133, 2, 143, 2, 154, 2, 165, 2, 178, 2,
        141, 2, 152, 2, 163, 2, 175, 2, 188, 2, 202, 2,
        160, 2, 172, 2, 185, 2, 199, 2, 213, 2, 229, 2,
        182, 2, 196, 2, 210, 2, 226, 2, 243, 2, 261, 2,
        207, 2, 223, 2, 239, 2, 257, 2, 276, 2, 296, 2,
        236, 2, 253, 2, 272, 2, 292, 2, 313, 2, 336, 2,
        268, 2, 287, 2, 309, 2, 331, 2, 356, 2, 382, 2,
        304, 2, 327, 2, 351, 2, 377, 2, 405, 2, 434, 2,
        0, 10, 621, 10, 0, 6, 746, 16};
    static final int[] START = {4, 214, 18, 170, 18, 143, 18, 107, 36, 0, 4, 143, 18, 127, 18, 113, 18, 107, 54};
    static final int[] CLEAR = {4, 170, 14, 143, 14, 107, 14, 85, 14, 107, 60};
    static final int[] GAME_OVER_TUNE = {4, 427, 38, 570, 38, 854, 88};

    static final int TICK_MS = 8;
    static final double CLOCK = 111861.0;

    static int durationMs(int[] effect) {
        int ticks = 0;
        for (int i = 2; i < effect.length; i += 2) {
            ticks += effect[i];
        }
        return ticks * TICK_MS;
    }

    /**
     * Two voices like the TMS9919's tone channels: effects and the siren,
     * synthesized live as square waves on a background thread. Long effects
     * (priority 4) mute the siren.
     */
    static final class Synth implements Runnable {
        static final int RATE = 22050;
        static final double SAMPLES_PER_TICK = RATE * TICK_MS / 1000.0;

        private SourceDataLine line;
        private int[] fx;
        private int fxNote;
        private double fxSample;
        private double fxPhase;
        private int fxPriority;
        private int sirenMode;
        private long sirenSample;
        private double sirenPhase;

        boolean start() {
            try {
                AudioFormat format = new AudioFormat(RATE, 16, 1, true, false);
                line = AudioSystem.getSourceDataLine(format);
                line.open(format, 4096);
                line.start();
            } catch (Exception | LinkageError e) {
                return false;
            }
            Thread thread = new Thread(this, "TI-Man sound");
            thread.setDaemon(true);
            thread.start();
            return true;
        }

        /** Starts an effect unless a higher-priority one is still playing. */
        synchronized void play(int[] effect) {
            if (fx != null && effect[0] < fxPriority) {
                return;
            }
            fx = effect;
            fxNote = 1;
            fxSample = 0;
            fxPriority = effect[0];
        }

        synchronized void setSiren(int mode) {
            sirenMode = mode;
        }

        synchronized void silence() {
            fx = null;
            sirenMode = 0;
        }

        @Override
        public void run() {
            short[] block = new short[256];
            byte[] bytes = new byte[block.length * 2];
            while (true) {
                synchronized (this) {
                    for (int i = 0; i < block.length; i++) {
                        block[i] = (short) nextSample();
                    }
                }
                for (int i = 0; i < block.length; i++) {
                    bytes[2 * i] = (byte) block[i];
                    bytes[2 * i + 1] = (byte) (block[i] >> 8);
                }
                line.write(bytes, 0, bytes.length);
            }
        }

        private int nextSample() {
            int sample = 0;
            boolean mute = false;
            if (fx != null) {
                int divider = fx[fxNote];
                if (divider > 0) {
                    sample += fxPhase < 0.5 ? 5200 : -5200;
                    fxPhase += CLOCK / divider / RATE;
                    if (fxPhase >= 1) {
                        fxPhase -= 1;
                    }
                }
                mute = fxPriority >= 4;
                fxSample += 1;
                if (fxSample >= fx[fxNote + 1] * SAMPLES_PER_TICK) {
                    fxSample = 0;
                    fxNote += 2;
                    if (fxNote >= fx.length) {
                        fx = null;
                    }
                }
            }
            if (sirenMode != 0 && !mute) {
                int tick = (int) (sirenSample / SAMPLES_PER_TICK);
                int divider;
                if (sirenMode == 2) {
                    divider = 320 - ((tick & 7) << 4);
                } else {
                    int r = ((tick & 63) >> 1) & 31;
                    if (r >= 16) {
                        r = 31 - r;
                    }
                    divider = 190 - (r << 2);
                }
                sample += sirenPhase < 0.5 ? 1600 : -1600;
                sirenPhase += CLOCK / divider / RATE;
                if (sirenPhase >= 1) {
                    sirenPhase -= 1;
                }
                sirenSample++;
            }
            return sample;
        }
    }

    // ------------------------------------------------------------------
    // Actors
    // ------------------------------------------------------------------

    static class Actor {
        int r, c, dir;
        double fromR, fromC;
        long moveStart;
        int moveMs = 1;

        void place(int row, int col) {
            r = row;
            c = col;
            fromR = row;
            fromC = col;
            moveStart = 0;
        }

        void moveTo(int row, int col, long now, int ms) {
            fromR = r;
            fromC = c;
            if (Math.abs(col - c) > 1) { // The tunnel wraps without gliding across the screen.
                fromC = col;
            }
            r = row;
            c = col;
            moveStart = now;
            moveMs = ms;
        }

        double progress(long now) {
            double t = (double) (now - moveStart) / moveMs;
            return t < 0 ? 0 : t > 1 ? 1 : t;
        }

        double x(long now) {
            return fromC + (c - fromC) * progress(now);
        }

        double y(long now) {
            return fromR + (r - fromR) * progress(now);
        }
    }

    static final class Ghost extends Actor {
        final int colour, cornerR, cornerC;
        int state = PEN;
        boolean frightened;
        int releaseStep;
        int prevR, prevC;

        Ghost(int colour, int cornerR, int cornerC) {
            this.colour = colour;
            this.cornerR = cornerR;
            this.cornerC = cornerC;
        }
    }

    static int reverse(int d) {
        return d == 0 ? 0 : (d + 1) % 4 + 1;
    }

    static int wrapCol(int c) {
        return c < 0 ? COLS - 1 : c >= COLS ? 0 : c;
    }

    static long now() {
        return System.nanoTime() / 1_000_000L;
    }

    // ------------------------------------------------------------------
    // The game
    // ------------------------------------------------------------------

    // Swing scales logical pixels on high-DPI screens; nearest-neighbour
    // scaling keeps the TI pixels sharp.
    static final int TILE = 24;
    static final int BOARD_X = TILE, BOARD_Y = 2 * TILE;

    private final JFrame frame;
    private final Synth sound = new Synth();

    private final Random random = new Random();
    private final Map<int[], BufferedImage[]> patterns = new IdentityHashMap<>();
    private final Font hudFont;
    private final Font bigFont;

    private final int[][] map = new int[ROWS][COLS];
    private final Actor player = new Actor();
    private final Ghost[] ghosts = {
        new Ghost(LIGHT_RED, 0, 16), new Ghost(MAGENTA, 0, 0),
        new Ghost(CYAN, 21, 16), new Ghost(DARK_YELLOW, 21, 0),
    };

    private final Path highScorePath;
    private int highScore;
    private boolean highScoreDirty;

    private int score, lives, remaining;
    private int startR, startC, spawnR, spawnC;
    private int wantDir, face;
    private int stepCount, frightLeft, eatCount, modeIndex, modeLeft;
    private boolean chompToggle;
    private int phase;
    private long phaseUntil, nextStep;

    TIMan(JFrame frame) {
        this.frame = frame;
        setPreferredSize(new Dimension((COLS + 2) * TILE, (ROWS + 3) * TILE));
        setBackground(color(BLACK));
        setFocusable(true);
        hudFont = new Font("Consolas", Font.BOLD, (int) (TILE * 0.7));
        bigFont = new Font("Consolas", Font.BOLD, (int) (TILE * 0.95));
        sound.start();

        highScorePath = findProjectFolder().resolve("data").resolve("high_score.txt");
        highScore = loadHighScore();

        addKeyListener(new KeyAdapter() {
            @Override
            public void keyPressed(KeyEvent e) {
                handleKey(e.getKeyCode());
            }
        });
        newGame();
        new Timer(10, e -> {
            update();
            repaint();
        }).start();
    }

    static Color color(int index) {
        return new Color(PALETTE[index]);
    }

    // --- Setup ---

    private void newGame() {
        score = 0;
        lives = 3;
        loadMaze();
        resetActors();
        startReady(START);
    }

    private void loadMaze() {
        remaining = 0;
        for (int r = 0; r < ROWS; r++) {
            for (int c = 0; c < COLS; c++) {
                char ch = MAZE[r].charAt(c);
                int cell = ch == '#' ? WALL_CELL : ch == '.' ? DOT_CELL
                        : ch == 'o' ? POWER_CELL : ch == '-' ? GATE_CELL : EMPTY;
                if (ch == 'T') {
                    startR = r;
                    startC = c;
                } else if (ch == 'G') {
                    spawnR = r;
                    spawnC = c;
                }
                if (cell == DOT_CELL || cell == POWER_CELL) {
                    remaining++;
                }
                map[r][c] = cell;
            }
        }
    }

    private void resetActors() {
        player.place(startR, startC);
        player.dir = 0;
        wantDir = 0;
        face = 2;
        stepCount = 0;
        frightLeft = 0;
        eatCount = 0;
        modeIndex = 0;
        modeLeft = PHASE_STEPS[0];
        for (int i = 0; i < ghosts.length; i++) {
            Ghost g = ghosts[i];
            g.place(spawnR, spawnC);
            g.prevR = spawnR;
            g.prevC = spawnC;
            g.dir = 1;
            g.state = PEN;
            g.frightened = false;
            g.releaseStep = i * 8;
        }
    }

    private void startReady(int[] jingle) {
        phase = READY;
        sound.silence();
        int ms = 1200;
        if (jingle != null) {
            sound.play(jingle);
            ms = durationMs(jingle) + 150;
        }
        phaseUntil = now() + ms;
    }

    // --- Main loop ---

    private void update() {
        long now = now();
        if (phase == READY) {
            if (now >= phaseUntil) {
                phase = PLAYING;
                nextStep = now;
                sound.setSiren(1);
            }
        } else if (phase == PLAYING) {
            // Catch up at most a few steps if the window was busy.
            for (int i = 0; i < 3 && phase == PLAYING && now >= nextStep; i++) {
                nextStep += STEP_MS;
                step(nextStep - STEP_MS);
            }
            if (now >= nextStep) {
                nextStep = now + STEP_MS;
            }
        } else if (phase == DYING) {
            if (now >= phaseUntil) {
                lives--;
                if (lives <= 0) {
                    phase = GAME_OVER;
                    sound.silence();
                    sound.play(GAME_OVER_TUNE);
                    saveHighScore();
                } else {
                    resetActors();
                    startReady(null);
                }
            }
        } else if (phase == CLEARED) {
            if (now >= phaseUntil) {
                loadMaze();
                resetActors();
                startReady(null);
            }
        }
    }

    private void step(long now) {
        stepCount++;
        updateMode();
        if (frightLeft > 0) {
            frightLeft--;
            if (frightLeft == 0) {
                for (Ghost g : ghosts) {
                    g.frightened = false;
                }
                sound.setSiren(1);
            }
        }

        int oldR = player.r, oldC = player.c;
        movePlayer(now);
        if (collide(-1, -1)) {
            return;
        }
        moveGhosts(now);
        if (collide(oldR, oldC)) {
            return;
        }
        releaseGhosts();

        if (remaining == 0) {
            phase = CLEARED;
            sound.silence();
            sound.play(CLEAR);
            phaseUntil = now() + durationMs(CLEAR) + 600;
        }
    }

    private void updateMode() {
        if (modeIndex >= PHASE_STEPS.length) {
            return;
        }
        if (--modeLeft > 0) {
            return;
        }
        modeIndex++;
        if (modeIndex < PHASE_STEPS.length) {
            modeLeft = PHASE_STEPS[modeIndex];
        }
        // Ghosts reverse when the phase changes.
        for (Ghost g : ghosts) {
            if (g.state == ACTIVE && !g.frightened) {
                g.dir = reverse(g.dir);
            }
        }
    }

    private boolean scatter() {
        return modeIndex < PHASE_STEPS.length && modeIndex % 2 == 0;
    }

    private int cell(int r, int c) {
        return r < 0 || r >= ROWS ? WALL_CELL : map[r][wrapCol(c)];
    }

    private boolean playerOpen(int r, int c) {
        int cell = cell(r, c);
        return cell != WALL_CELL && cell != GATE_CELL;
    }

    private void movePlayer(long now) {
        Actor p = player;
        int w = wantDir;
        if (w != 0 && playerOpen(p.r + DR[w], p.c + DC[w])) {
            p.dir = w;
        }
        int d = p.dir;
        if (d == 0) {
            return;
        }
        int r = p.r + DR[d], c = wrapCol(p.c + DC[d]);
        if (!playerOpen(r, c)) {
            return;
        }
        p.moveTo(r, c, now, STEP_MS);
        face = d;

        if (map[r][c] == DOT_CELL) {
            map[r][c] = EMPTY;
            remaining--;
            addScore(10);
            chompToggle = !chompToggle;
            sound.play(chompToggle ? CHOMP1 : CHOMP2);
        } else if (map[r][c] == POWER_CELL) {
            map[r][c] = EMPTY;
            remaining--;
            addScore(50);
            frightLeft = FRIGHT_STEPS;
            eatCount = 0;
            for (Ghost g : ghosts) {
                if (g.state != PEN) {
                    g.frightened = true;
                    g.dir = reverse(g.dir);
                }
            }
            sound.play(POWER_UP);
            sound.setSiren(2);
        }
    }

    private void moveGhosts(long now) {
        for (Ghost g : ghosts) {
            g.prevR = g.r;
            g.prevC = g.c;
            if (g.state == PEN) {
                continue;
            }
            if (g.state == EXITING) {
                g.moveTo(g.r - 1, g.c, now, STEP_MS);
                if (g.r < spawnR - 1) {
                    g.state = ACTIVE;
                    g.dir = 4;
                }
                continue;
            }
            // Frightened ghosts move at half speed.
            if (g.frightened && (stepCount & 1) != 0) {
                continue;
            }

            int[] t = target(g);
            int back = reverse(g.dir);
            int best = 0, bestDist = Integer.MAX_VALUE;
            for (int pass = 0; pass < 2 && best == 0; pass++) {
                for (int d : TIE_ORDER) {
                    if (d == back && pass == 0) {
                        continue;
                    }
                    int r = g.r + DR[d], c = wrapCol(g.c + DC[d]);
                    int cell = cell(r, c);
                    if (cell == WALL_CELL || cell == GATE_CELL) {
                        continue;
                    }
                    int dist = (t[0] - r) * (t[0] - r) + (t[1] - c) * (t[1] - c);
                    if (dist < bestDist) {
                        best = d;
                        bestDist = dist;
                    }
                }
            }
            if (best == 0) {
                continue;
            }
            g.dir = best;
            g.moveTo(g.r + DR[best], wrapCol(g.c + DC[best]), now, g.frightened ? 2 * STEP_MS : STEP_MS);
        }
    }

    private int[] target(Ghost g) {
        if (g.frightened) {
            return new int[] {random.nextInt(ROWS), random.nextInt(COLS)};
        }
        if (scatter()) {
            return new int[] {g.cornerR, g.cornerC};
        }
        Actor p = player;
        int d = p.dir != 0 ? p.dir : face;
        Ghost red = ghosts[0];
        if (g == red) { // Red chases the player.
            return new int[] {p.r, p.c};
        }
        if (g == ghosts[1]) { // Pink aims four tiles ahead.
            return new int[] {p.r + 4 * DR[d], p.c + 4 * DC[d]};
        }
        if (g == ghosts[2]) { // Cyan reflects red across a point two tiles ahead.
            int ar = p.r + 2 * DR[d], ac = p.c + 2 * DC[d];
            return new int[] {2 * ar - red.r, 2 * ac - red.c};
        }
        // Orange chases from far away and retreats to its corner when close.
        int dr = p.r - g.r, dc = p.c - g.c;
        if (dr * dr + dc * dc > 64) {
            return new int[] {p.r, p.c};
        }
        return new int[] {g.cornerR, g.cornerC};
    }

    private void releaseGhosts() {
        if (frightLeft > 0) {
            return;
        }
        for (Ghost g : ghosts) {
            if (g.state == EXITING) {
                return; // One at a time through the gate.
            }
        }
        for (Ghost g : ghosts) {
            if (g.state == PEN && stepCount >= g.releaseStep) {
                g.state = EXITING;
                return;
            }
        }
    }

    /** Same tile, or (after the ghosts move) the player and a ghost swapped head-on. */
    private boolean collide(int oldR, int oldC) {
        Actor p = player;
        for (Ghost g : ghosts) {
            if (g.state == PEN) {
                continue;
            }
            boolean hit = (g.r == p.r && g.c == p.c)
                    || (g.r == oldR && g.c == oldC && g.prevR == p.r && g.prevC == p.c);
            if (!hit) {
                continue;
            }
            if (g.frightened) {
                addScore(200 << Math.min(eatCount, 3));
                eatCount++;
                g.frightened = false;
                g.state = PEN;
                g.place(spawnR, spawnC);
                g.prevR = spawnR;
                g.prevC = spawnC;
                g.releaseStep = stepCount + 8;
                sound.play(GHOST_EATEN);
                continue;
            }
            phase = DYING;
            sound.silence();
            sound.play(DEATH);
            phaseUntil = now() + durationMs(DEATH) + 400;
            return true;
        }
        return false;
    }

    private void addScore(int points) {
        score += points;
        if (score > highScore) {
            highScore = score;
            highScoreDirty = true;
        }
    }

    // --- High score file (shared with the C#, Python and x86-64 versions) ---

    // data/high_score.txt in the project folder is shared by all PC versions.
    // The jar is in build/ and the source in src/, so the project folder is the
    // parent of either one's folder. Run straight from source, the class has no
    // location, but the launcher's command line names the .java file.
    private static Path findProjectFolder() {
        try {
            Path program = null;
            java.security.CodeSource source = TIMan.class.getProtectionDomain().getCodeSource();
            if (source != null && source.getLocation() != null) {
                program = Paths.get(source.getLocation().toURI());
            } else {
                String command = System.getProperty("sun.java.command", "");
                int start = command.indexOf(' ');
                int end = start < 0 ? -1 : command.toLowerCase().indexOf(".java", start);
                if (end > start) {
                    program = Paths.get(command.substring(start + 1, end + 5).trim());
                }
            }
            if (program != null) {
                Path parent = program.toAbsolutePath().getParent();
                if (parent != null && parent.getParent() != null) {
                    return parent.getParent();
                }
            }
        } catch (Exception e) {
            // Fall through to searching from the current folder.
        }
        Path here = Paths.get("").toAbsolutePath();
        for (Path p = here; p != null; p = p.getParent()) {
            if (Files.exists(p.resolve("src").resolve("TI-Man.java"))) {
                return p;
            }
        }
        return here;
    }

    private int loadHighScore() {
        try {
            return Integer.parseInt(new String(Files.readAllBytes(highScorePath), StandardCharsets.US_ASCII).trim());
        } catch (IOException | NumberFormatException e) {
            return 0;
        }
    }

    private void saveHighScore() {
        if (!highScoreDirty) {
            return;
        }
        try {
            Files.createDirectories(highScorePath.getParent());
            Files.write(highScorePath, Integer.toString(highScore).getBytes(StandardCharsets.US_ASCII));
            highScoreDirty = false;
        } catch (IOException e) {
            // Keep playing without saving.
        }
    }

    // --- Input ---

    private void handleKey(int key) {
        switch (key) {
            case KeyEvent.VK_W: case KeyEvent.VK_UP: wantDir = 1; break;
            case KeyEvent.VK_D: case KeyEvent.VK_RIGHT: wantDir = 2; break;
            case KeyEvent.VK_S: case KeyEvent.VK_DOWN: wantDir = 3; break;
            case KeyEvent.VK_A: case KeyEvent.VK_LEFT: wantDir = 4; break;
            case KeyEvent.VK_N: newGame(); break;
            case KeyEvent.VK_Q: case KeyEvent.VK_ESCAPE: quit(); break;
            default: break;
        }
    }

    void quit() {
        saveHighScore();
        frame.dispose();
        System.exit(0);
    }

    // --- Drawing ---

    private BufferedImage pattern(int[] rows, int colour) {
        BufferedImage[] byColour = patterns.computeIfAbsent(rows, k -> new BufferedImage[16]);
        if (byColour[colour] == null) {
            BufferedImage img = new BufferedImage(8, 8, BufferedImage.TYPE_INT_ARGB);
            for (int y = 0; y < 8; y++) {
                for (int x = 0; x < 8; x++) {
                    if ((rows[y] & (0x80 >> x)) != 0) {
                        img.setRGB(x, y, 0xFF000000 | PALETTE[colour]);
                    }
                }
            }
            byColour[colour] = img;
        }
        return byColour[colour];
    }

    private void blit(Graphics2D g, int[] rows, int colour, double col, double row) {
        int x = (int) Math.round(BOARD_X + col * TILE);
        int y = (int) Math.round(BOARD_Y + row * TILE);
        g.drawImage(pattern(rows, colour), x, y, TILE, TILE, null);
    }

    @Override
    protected void paintComponent(Graphics graphics) {
        super.paintComponent(graphics);
        Graphics2D g = (Graphics2D) graphics;
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_NEAREST_NEIGHBOR);
        g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
        long now = now();
        drawHud(g);

        // Walls flash white while the cleared-maze fanfare plays.
        int wallColour = phase == CLEARED && ((now / 250) & 1) != 0 ? WHITE : LIGHT_BLUE;
        boolean powerHidden = phase == PLAYING && ((now / 200) & 1) != 0;
        for (int r = 0; r < ROWS; r++) {
            for (int c = 0; c < COLS; c++) {
                switch (map[r][c]) {
                    case WALL_CELL: blit(g, WALL, wallColour, c, r); break;
                    case DOT_CELL: blit(g, DOT, WHITE, c, r); break;
                    case POWER_CELL:
                        // Power pellets blink during play.
                        if (!powerHidden) {
                            blit(g, POWER, WHITE, c, r);
                        }
                        break;
                    case GATE_CELL: blit(g, GATE, WHITE, c, r); break;
                    default: break;
                }
            }
        }

        if (phase != DYING && phase != CLEARED && phase != GAME_OVER) {
            for (int i = ghosts.length - 1; i >= 0; i--) {
                Ghost gh = ghosts[i];
                if (gh.frightened) {
                    boolean flash = frightLeft <= FLASH_STEPS && frightLeft % 2 == 0;
                    blit(g, SCARED, flash ? WHITE : DARK_BLUE, gh.x(now), gh.y(now));
                } else {
                    blit(g, GHOST, gh.colour, gh.x(now), gh.y(now));
                }
            }
        }

        if (phase != GAME_OVER) {
            int sprite = face;
            double t = player.progress(now);
            if (phase == DYING || (phase == PLAYING && t >= 0.5 && t < 1)) {
                sprite = 0;
            }
            blit(g, PLAYER[sprite], LIGHT_YELLOW, player.x(now), player.y(now));
        }

        if (phase == READY) {
            drawCentered(g, "READY", LIGHT_YELLOW, spawnR + 2);
        } else if (phase == GAME_OVER) {
            drawCentered(g, "GAME OVER", LIGHT_RED, spawnR + 2);
            drawCentered(g, "N: NEW GAME  Q: QUIT", WHITE, spawnR + 4);
        }
    }

    private void drawHud(Graphics2D g) {
        int width = getWidth();
        int t = TILE;
        g.setFont(hudFont);
        FontMetrics fm = g.getFontMetrics();
        int top = t / 8 + fm.getAscent();
        int bottom = t - t / 8 + fm.getAscent();
        g.setColor(color(LIGHT_RED));
        g.drawString("1UP", t, top);
        g.drawString("HIGH SCORE", (width - fm.stringWidth("HIGH SCORE")) / 2, top);
        g.setColor(color(WHITE));
        g.drawString(String.format("%05d", score), t, bottom);
        String high = String.format("%05d", highScore);
        g.drawString(high, (width - fm.stringWidth(high)) / 2, bottom);
        // Spare lives along the bottom.
        for (int i = 0; i < Math.min(lives - 1, 5); i++) {
            blit(g, PLAYER[4], LIGHT_YELLOW, i * 2, ROWS);
        }
    }

    private void drawCentered(Graphics2D g, String text, int colour, int row) {
        g.setFont(bigFont);
        FontMetrics fm = g.getFontMetrics();
        int w = fm.stringWidth(text), h = fm.getHeight();
        int x = (getWidth() - w) / 2;
        int y = BOARD_Y + row * TILE + TILE / 2 - h / 2;
        g.setColor(color(BLACK));
        g.fillRect(x - 4, y, w + 8, h);
        g.setColor(color(colour));
        g.drawString(text, x, y + fm.getAscent());
    }

    public static void main(String[] args) {
        SwingUtilities.invokeLater(() -> {
            JFrame frame = new JFrame("TI-Man");
            TIMan game = new TIMan(frame);
            frame.setDefaultCloseOperation(JFrame.DO_NOTHING_ON_CLOSE);
            frame.addWindowListener(new WindowAdapter() {
                @Override
                public void windowClosing(WindowEvent e) {
                    game.quit();
                }
            });
            frame.add(game);
            frame.setResizable(false);
            frame.pack();
            frame.setLocationRelativeTo(null);
            frame.setVisible(true);
            game.requestFocusInWindow();
        });
    }
}
