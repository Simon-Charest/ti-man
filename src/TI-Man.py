"""TI-Man: Pac-Man Clone for TI-99/4A (Python / Pygame version).

A Pygame port of the TI-99/4A game. It uses the same 22-by-17 maze, ghost
rules, 8x8 patterns, TMS9918A colours and TMS9919-style sound effects as the
assembly version, and glides the player and ghosts between tiles.

Run:  python src/TI-Man.py      (needs Pygame: python -m pip install pygame)
Keys: W A S D or arrow keys move, N new game, Q or Esc quit.
"""

import array
import os
import random
import sys

os.environ.setdefault("PYGAME_HIDE_SUPPORT_PROMPT", "1")
import pygame  # noqa: E402

# ---------------------------------------------------------------------------
# TMS9918A palette and 8x8 patterns
# ---------------------------------------------------------------------------

PALETTE = [
    (0, 0, 0), (0x00, 0x00, 0x00), (0x21, 0xC8, 0x42), (0x5E, 0xDC, 0x78),
    (0x54, 0x55, 0xED), (0x7D, 0x76, 0xFC), (0xD4, 0x52, 0x4D), (0x42, 0xEB, 0xF5),
    (0xFC, 0x55, 0x54), (0xFF, 0x79, 0x78), (0xD4, 0xC1, 0x54), (0xE6, 0xCE, 0x80),
    (0x21, 0xB0, 0x3B), (0xC9, 0x5B, 0xBA), (0xCC, 0xCC, 0xCC), (0xFF, 0xFF, 0xFF),
]
BLACK, DARK_BLUE, LIGHT_BLUE, CYAN = 1, 4, 5, 7
LIGHT_RED, DARK_YELLOW, LIGHT_YELLOW, MAGENTA, WHITE = 9, 10, 11, 13, 15

WALL = (0xFF,) * 8
DOT = (0x00, 0x00, 0x00, 0x18, 0x18, 0x00, 0x00, 0x00)
POWER = (0x00, 0x3C, 0x7E, 0x7E, 0x7E, 0x7E, 0x3C, 0x00)
GATE = (0x00, 0x00, 0x00, 0xFF, 0xFF, 0x00, 0x00, 0x00)
# Player: index 0 closed mouth, 1-4 open mouth facing up/right/down/left.
PLAYER = (
    (0x3C, 0x7E, 0xFF, 0xFF, 0xFF, 0xFF, 0x7E, 0x3C),
    (0x00, 0x62, 0xE3, 0xF7, 0xDF, 0xFF, 0x7E, 0x3C),
    (0x3C, 0x7E, 0xEE, 0xF8, 0xF0, 0xF8, 0x7E, 0x3C),
    (0x3C, 0x7E, 0xFF, 0xDF, 0xF7, 0xE3, 0x62, 0x00),
    (0x3C, 0x7E, 0x77, 0x1F, 0x0F, 0x1F, 0x7E, 0x3C),
)
GHOST = (0x3C, 0x7E, 0xDB, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF)
SCARED = (0x3C, 0x7E, 0xFF, 0xDB, 0xFF, 0xA5, 0xDB, 0xFF)

# ---------------------------------------------------------------------------
# Maze and rules
# ---------------------------------------------------------------------------

MAZE = (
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
)
ROWS, COLS = len(MAZE), len(MAZE[0])
EMPTY, WALL_CELL, DOT_CELL, POWER_CELL, GATE_CELL = range(5)

STEP_MS = 140
FRIGHT_STEPS, FLASH_STEPS = 40, 10
# Up, right, down, left; ghosts break ties in up/left/down/right order.
DR = (0, -1, 0, 1, 0)
DC = (0, 0, 1, 0, -1)
TIE_ORDER = (1, 4, 3, 2)
# Scatter/chase phase lengths in steps; even phases scatter, then chase forever.
PHASE_STEPS = (20, 60, 20, 60, 15, 60, 15)

READY, PLAYING, DYING, CLEARED, GAME_OVER = range(5)
PEN, EXITING, ACTIVE = range(3)

# ---------------------------------------------------------------------------
# Sound: effect tables of (divider, ticks) pairs after a priority, as in the
# assembly version. Frequency = 111861 / divider; one tick is 8 ms.
# ---------------------------------------------------------------------------

CHOMP1 = (1, 215, 2, 256, 2, 304, 2, 362, 2, 430, 2)
CHOMP2 = (1, 430, 2, 362, 2, 304, 2, 256, 2, 215, 2)
POWER_UP = (2, 285, 6, 214, 6, 170, 6, 143, 6, 107, 10)
GHOST_EATEN = (3, 508, 1, 443, 1, 385, 1, 335, 1, 292, 1, 254, 1, 221, 1, 193, 1,
               168, 1, 146, 1, 127, 1, 111, 1, 96, 1, 84, 1, 73, 1, 64, 1, 64, 8)
DEATH = (4,
         124, 2, 133, 2, 143, 2, 154, 2, 165, 2, 178, 2,
         141, 2, 152, 2, 163, 2, 175, 2, 188, 2, 202, 2,
         160, 2, 172, 2, 185, 2, 199, 2, 213, 2, 229, 2,
         182, 2, 196, 2, 210, 2, 226, 2, 243, 2, 261, 2,
         207, 2, 223, 2, 239, 2, 257, 2, 276, 2, 296, 2,
         236, 2, 253, 2, 272, 2, 292, 2, 313, 2, 336, 2,
         268, 2, 287, 2, 309, 2, 331, 2, 356, 2, 382, 2,
         304, 2, 327, 2, 351, 2, 377, 2, 405, 2, 434, 2,
         0, 10, 621, 10, 0, 6, 746, 16)
START = (4, 214, 18, 170, 18, 143, 18, 107, 36, 0, 4, 143, 18, 127, 18, 113, 18, 107, 54)
CLEAR = (4, 170, 14, 143, 14, 107, 14, 85, 14, 107, 60)
GAME_OVER_TUNE = (4, 427, 38, 570, 38, 854, 88)

TICK_MS = 8
CLOCK = 111861.0
RATE = 22050


def duration_ms(effect):
    return sum(effect[2::2]) * TICK_MS


class Sound:
    """Two voices like the TMS9919's tone channels: effects and the siren.

    Each effect and both siren cycles are rendered once as square waves; the
    siren loops on its own channel and is muted while long effects play.
    """

    def __init__(self):
        self.ok = False
        try:
            if not pygame.mixer.get_init():
                pygame.mixer.init()
            freq, _, channels = pygame.mixer.get_init()
            self.rate, self.channels = freq, channels
            self.fx_channel = pygame.mixer.Channel(0)
            self.siren_channel = pygame.mixer.Channel(1)
            self.cache = {}
            self.siren_sounds = {1: self._siren(False), 2: self._siren(True)}
            self.ok = True
        except pygame.error:
            pass
        self.fx_priority = 0
        self.fx_until = 0
        self.siren_mode = 0
        self.siren_playing = 0

    def _render(self, notes, volume):
        """notes: (frequency, ticks) pairs -> pygame Sound."""
        samples = array.array("h")
        per_tick = self.rate * TICK_MS // 1000
        level = int(32767 * volume)
        phase = 0.0
        for freq, ticks in notes:
            for _ in range(per_tick * ticks):
                if freq > 0:
                    samples.append(level if phase < 0.5 else -level)
                    phase += freq / self.rate
                    if phase >= 1:
                        phase -= 1
                else:
                    samples.append(0)
        if self.channels > 1:
            wide = array.array("h")
            for s in samples:
                wide.extend((s,) * self.channels)
            samples = wide
        return pygame.mixer.Sound(buffer=samples.tobytes())

    def _siren(self, fright):
        notes = []
        if fright:
            for phase in range(8):
                notes.append((CLOCK / (320 - (phase << 4)), 1))
        else:
            for phase in range(64):
                r = (phase >> 1) & 31
                if r >= 16:
                    r = 31 - r
                notes.append((CLOCK / (190 - (r << 2)), 1))
        return self._render(notes, 0.05)

    def play(self, effect):
        """Start an effect unless a higher-priority one is still playing."""
        if not self.ok:
            return
        now = pygame.time.get_ticks()
        if now < self.fx_until and effect[0] < self.fx_priority:
            return
        sound = self.cache.get(effect)
        if sound is None:
            notes = [(0 if d == 0 else CLOCK / d, t) for d, t in zip(effect[1::2], effect[2::2])]
            sound = self._render(notes, 0.16)
            self.cache[effect] = sound
        self.fx_channel.play(sound)
        self.fx_priority = effect[0]
        self.fx_until = now + duration_ms(effect)

    def set_siren(self, mode):
        self.siren_mode = mode

    def silence(self):
        if self.ok:
            self.fx_channel.stop()
        self.fx_until = 0
        self.siren_mode = 0

    def update(self):
        """Keep the siren in step with the current mode; long effects mute it."""
        if not self.ok:
            return
        mode = self.siren_mode
        if pygame.time.get_ticks() < self.fx_until and self.fx_priority >= 4:
            mode = 0
        if mode == self.siren_playing:
            return
        self.siren_channel.stop()
        if mode:
            self.siren_channel.play(self.siren_sounds[mode], loops=-1)
        self.siren_playing = mode


# ---------------------------------------------------------------------------
# Actors
# ---------------------------------------------------------------------------

class Actor:
    def __init__(self):
        self.r = self.c = self.dir = 0
        self.from_r = self.from_c = 0.0
        self.move_start = 0
        self.move_ms = 1

    def place(self, r, c):
        self.r, self.c = r, c
        self.from_r, self.from_c = float(r), float(c)
        self.move_start = 0

    def move_to(self, r, c, now, ms):
        self.from_r, self.from_c = float(self.r), float(self.c)
        if abs(c - self.c) > 1:  # The tunnel wraps without gliding across the screen.
            self.from_c = float(c)
        self.r, self.c = r, c
        self.move_start, self.move_ms = now, ms

    def progress(self, now):
        t = (now - self.move_start) / self.move_ms
        return 0.0 if t < 0 else 1.0 if t > 1 else t

    def position(self, now):
        t = self.progress(now)
        return (self.from_c + (self.c - self.from_c) * t,
                self.from_r + (self.r - self.from_r) * t)


class Ghost(Actor):
    def __init__(self, colour, corner):
        super().__init__()
        self.colour = colour
        self.corner_r, self.corner_c = corner
        self.state = PEN
        self.frightened = False
        self.release_step = 0
        self.prev_r = self.prev_c = 0


def reverse(d):
    return 0 if d == 0 else (d + 1) % 4 + 1


def wrap_col(c):
    return COLS - 1 if c < 0 else 0 if c >= COLS else c


def display_scale():
    """TI pixels drawn as 3x3 blocks at 100% display scaling, more on high-DPI screens."""
    if sys.platform == "win32":
        try:
            import ctypes
            ctypes.windll.user32.SetProcessDPIAware()
            dc = ctypes.windll.user32.GetDC(0)
            dpi = ctypes.windll.gdi32.GetDeviceCaps(dc, 90)  # LOGPIXELSY
            ctypes.windll.user32.ReleaseDC(0, dc)
            return max(1, round(3 * dpi / 96))
        except (AttributeError, OSError):
            pass
    return 3


# ---------------------------------------------------------------------------
# The game
# ---------------------------------------------------------------------------

class Game:
    def __init__(self):
        scale = display_scale()
        pygame.mixer.pre_init(RATE, -16, 1, 512)
        pygame.init()
        self.tile = 8 * scale
        self.board_x, self.board_y = self.tile, 2 * self.tile
        self.screen = pygame.display.set_mode(((COLS + 2) * self.tile, (ROWS + 3) * self.tile))
        pygame.display.set_caption("TI-Man")
        self.hud_font = pygame.font.SysFont("consolas", int(self.tile * 0.7), bold=True)
        self.big_font = pygame.font.SysFont("consolas", int(self.tile * 0.95), bold=True)
        self.patterns = {}
        self.sound = Sound()
        self.joystick = None
        self.joy_fire_was_down = False
        self.chomp_toggle = False

        self.map = [[EMPTY] * COLS for _ in range(ROWS)]
        self.player = Actor()
        colours = (LIGHT_RED, MAGENTA, CYAN, DARK_YELLOW)
        corners = ((0, 16), (0, 0), (21, 16), (21, 0))
        self.ghosts = [Ghost(colours[i], corners[i]) for i in range(4)]

        # data/high_score.txt in the project folder, shared by all PC versions.
        self.high_score_path = os.path.join(
            os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "high_score.txt")
        self.high_score = self.load_high_score()
        self.high_score_dirty = False
        self.new_game()

    # --- Setup ---

    def new_game(self):
        self.score = 0
        self.lives = 3
        self.load_maze()
        self.reset_actors()
        self.start_ready(START)

    def load_maze(self):
        self.remaining = 0
        codes = {"#": WALL_CELL, ".": DOT_CELL, "o": POWER_CELL, "-": GATE_CELL}
        for r, line in enumerate(MAZE):
            for c, ch in enumerate(line):
                cell = codes.get(ch, EMPTY)
                if ch == "T":
                    self.start_r, self.start_c = r, c
                elif ch == "G":
                    self.spawn_r, self.spawn_c = r, c
                if cell in (DOT_CELL, POWER_CELL):
                    self.remaining += 1
                self.map[r][c] = cell

    def reset_actors(self):
        self.player.place(self.start_r, self.start_c)
        self.player.dir = 0
        self.want_dir = 0
        self.face = 2
        self.step_count = 0
        self.fright_left = 0
        self.eat_count = 0
        self.mode_index = 0
        self.mode_left = PHASE_STEPS[0]
        for i, g in enumerate(self.ghosts):
            g.place(self.spawn_r, self.spawn_c)
            g.prev_r, g.prev_c = self.spawn_r, self.spawn_c
            g.dir = 1
            g.state = PEN
            g.frightened = False
            g.release_step = i * 8

    def start_ready(self, jingle):
        self.phase = READY
        self.sound.silence()
        ms = 1200
        if jingle:
            self.sound.play(jingle)
            ms = duration_ms(jingle) + 150
        self.phase_until = pygame.time.get_ticks() + ms

    # --- Main loop ---

    def run(self):
        clock = pygame.time.Clock()
        self.running = True
        while self.running:
            for event in pygame.event.get():
                self.handle_event(event)
            self.read_joystick()
            self.update()
            self.sound.update()
            self.draw()
            clock.tick(60)
        self.save_high_score()
        pygame.quit()

    def update(self):
        now = pygame.time.get_ticks()
        if self.phase == READY:
            if now >= self.phase_until:
                self.phase = PLAYING
                self.next_step = now
                self.sound.set_siren(1)
        elif self.phase == PLAYING:
            # Catch up at most a few steps if the window was busy.
            for _ in range(3):
                if self.phase != PLAYING or now < self.next_step:
                    break
                self.next_step += STEP_MS
                self.step(self.next_step - STEP_MS)
            if now >= self.next_step:
                self.next_step = now + STEP_MS
        elif self.phase == DYING:
            if now >= self.phase_until:
                self.lives -= 1
                if self.lives <= 0:
                    self.phase = GAME_OVER
                    self.sound.silence()
                    self.sound.play(GAME_OVER_TUNE)
                    self.save_high_score()
                else:
                    self.reset_actors()
                    self.start_ready(None)
        elif self.phase == CLEARED:
            if now >= self.phase_until:
                self.load_maze()
                self.reset_actors()
                self.start_ready(None)

    def step(self, now):
        self.step_count += 1
        self.update_mode()
        if self.fright_left > 0:
            self.fright_left -= 1
            if self.fright_left == 0:
                for g in self.ghosts:
                    g.frightened = False
                self.sound.set_siren(1)

        old_r, old_c = self.player.r, self.player.c
        self.move_player(now)
        if self.collide(-1, -1):
            return
        self.move_ghosts(now)
        if self.collide(old_r, old_c):
            return
        self.release_ghosts()

        if self.remaining == 0:
            self.phase = CLEARED
            self.sound.silence()
            self.sound.play(CLEAR)
            self.phase_until = pygame.time.get_ticks() + duration_ms(CLEAR) + 600

    def update_mode(self):
        if self.mode_index >= len(PHASE_STEPS):
            return
        self.mode_left -= 1
        if self.mode_left > 0:
            return
        self.mode_index += 1
        if self.mode_index < len(PHASE_STEPS):
            self.mode_left = PHASE_STEPS[self.mode_index]
        # Ghosts reverse when the phase changes.
        for g in self.ghosts:
            if g.state == ACTIVE and not g.frightened:
                g.dir = reverse(g.dir)

    @property
    def scatter(self):
        return self.mode_index < len(PHASE_STEPS) and self.mode_index % 2 == 0

    def cell(self, r, c):
        if r < 0 or r >= ROWS:
            return WALL_CELL
        return self.map[r][wrap_col(c)]

    def player_open(self, r, c):
        return self.cell(r, c) not in (WALL_CELL, GATE_CELL)

    def move_player(self, now):
        p = self.player
        w = self.want_dir
        if w and self.player_open(p.r + DR[w], p.c + DC[w]):
            p.dir = w
        d = p.dir
        if not d:
            return
        r, c = p.r + DR[d], wrap_col(p.c + DC[d])
        if not self.player_open(r, c):
            return
        p.move_to(r, c, now, STEP_MS)
        self.face = d

        cell = self.map[r][c]
        if cell == DOT_CELL:
            self.map[r][c] = EMPTY
            self.remaining -= 1
            self.add_score(10)
            self.chomp_toggle = not self.chomp_toggle
            self.sound.play(CHOMP1 if self.chomp_toggle else CHOMP2)
        elif cell == POWER_CELL:
            self.map[r][c] = EMPTY
            self.remaining -= 1
            self.add_score(50)
            self.fright_left = FRIGHT_STEPS
            self.eat_count = 0
            for g in self.ghosts:
                if g.state != PEN:
                    g.frightened = True
                    g.dir = reverse(g.dir)
            self.sound.play(POWER_UP)
            self.sound.set_siren(2)

    def move_ghosts(self, now):
        for g in self.ghosts:
            g.prev_r, g.prev_c = g.r, g.c
            if g.state == PEN:
                continue
            if g.state == EXITING:
                g.move_to(g.r - 1, g.c, now, STEP_MS)
                if g.r < self.spawn_r - 1:
                    g.state = ACTIVE
                    g.dir = 4
                continue
            # Frightened ghosts move at half speed.
            if g.frightened and self.step_count & 1:
                continue

            tr, tc = self.target(g)
            back = reverse(g.dir)
            best, best_dist = 0, None
            for allow_back in (False, True):
                for d in TIE_ORDER:
                    if d == back and not allow_back:
                        continue
                    r, c = g.r + DR[d], wrap_col(g.c + DC[d])
                    if self.cell(r, c) in (WALL_CELL, GATE_CELL):
                        continue
                    dist = (tr - r) ** 2 + (tc - c) ** 2
                    if best_dist is None or dist < best_dist:
                        best, best_dist = d, dist
                if best:
                    break
            if not best:
                continue
            g.dir = best
            g.move_to(g.r + DR[best], wrap_col(g.c + DC[best]), now,
                      2 * STEP_MS if g.frightened else STEP_MS)

    def target(self, g):
        if g.frightened:
            return random.randrange(ROWS), random.randrange(COLS)
        if self.scatter:
            return g.corner_r, g.corner_c
        p = self.player
        d = p.dir or self.face
        red = self.ghosts[0]
        if g is red:  # Red chases the player.
            return p.r, p.c
        if g is self.ghosts[1]:  # Pink aims four tiles ahead.
            return p.r + 4 * DR[d], p.c + 4 * DC[d]
        if g is self.ghosts[2]:  # Cyan reflects red across a point two tiles ahead.
            ar, ac = p.r + 2 * DR[d], p.c + 2 * DC[d]
            return 2 * ar - red.r, 2 * ac - red.c
        # Orange chases from far away and retreats to its corner when close.
        if (p.r - g.r) ** 2 + (p.c - g.c) ** 2 > 64:
            return p.r, p.c
        return g.corner_r, g.corner_c

    def release_ghosts(self):
        if self.fright_left > 0:
            return
        if any(g.state == EXITING for g in self.ghosts):
            return  # One at a time through the gate.
        for g in self.ghosts:
            if g.state == PEN and self.step_count >= g.release_step:
                g.state = EXITING
                return

    def collide(self, old_r, old_c):
        """Same tile, or (after the ghosts move) the player and a ghost swapped head-on."""
        p = self.player
        for g in self.ghosts:
            if g.state == PEN:
                continue
            hit = (g.r, g.c) == (p.r, p.c) or (
                (g.r, g.c) == (old_r, old_c) and (g.prev_r, g.prev_c) == (p.r, p.c))
            if not hit:
                continue
            if g.frightened:
                self.add_score(200 << min(self.eat_count, 3))
                self.eat_count += 1
                g.frightened = False
                g.state = PEN
                g.place(self.spawn_r, self.spawn_c)
                g.prev_r, g.prev_c = self.spawn_r, self.spawn_c
                g.release_step = self.step_count + 8
                self.sound.play(GHOST_EATEN)
                continue
            self.phase = DYING
            self.sound.silence()
            self.sound.play(DEATH)
            self.phase_until = pygame.time.get_ticks() + duration_ms(DEATH) + 400
            return True
        return False

    def add_score(self, points):
        self.score += points
        if self.score > self.high_score:
            self.high_score = self.score
            self.high_score_dirty = True

    # --- High score file ---

    def load_high_score(self):
        try:
            with open(self.high_score_path, encoding="ascii") as f:
                return int(f.read().strip())
        except (OSError, ValueError):
            return 0

    def save_high_score(self):
        if not self.high_score_dirty:
            return
        try:
            os.makedirs(os.path.dirname(self.high_score_path), exist_ok=True)
            with open(self.high_score_path, "w", encoding="ascii") as f:
                f.write(str(self.high_score))
            self.high_score_dirty = False
        except OSError:
            pass

    # --- Input ---

    KEY_DIRS = {
        pygame.K_w: 1, pygame.K_UP: 1, pygame.K_d: 2, pygame.K_RIGHT: 2,
        pygame.K_s: 3, pygame.K_DOWN: 3, pygame.K_a: 4, pygame.K_LEFT: 4,
    }

    def handle_event(self, event):
        if event.type == pygame.QUIT:
            self.running = False
        elif event.type == pygame.KEYDOWN:
            if event.key in self.KEY_DIRS:
                self.want_dir = self.KEY_DIRS[event.key]
            elif event.key == pygame.K_n:
                self.new_game()
            elif event.key in (pygame.K_q, pygame.K_ESCAPE):
                self.running = False
        elif event.type == pygame.JOYDEVICEADDED and self.joystick is None:
            self.joystick = pygame.joystick.Joystick(event.device_index)
        elif event.type == pygame.JOYDEVICEREMOVED:
            if self.joystick is not None and self.joystick.get_instance_id() == event.instance_id:
                self.joystick = None

    def read_joystick(self):
        """The first game controller: D-pad or stick, single directions only."""
        j = self.joystick
        if j is None:
            return
        fire = j.get_numbuttons() > 0 and j.get_button(0)
        if fire and not self.joy_fire_was_down and self.phase == GAME_OVER:
            self.new_game()
        self.joy_fire_was_down = fire

        x = y = 0
        if j.get_numhats() > 0:
            x, y = j.get_hat(0)
            y = -y
        if x == 0 and y == 0 and j.get_numaxes() >= 2:
            ax, ay = j.get_axis(0), j.get_axis(1)
            x = -1 if ax < -0.5 else 1 if ax > 0.5 else 0
            y = -1 if ay < -0.5 else 1 if ay > 0.5 else 0
        if x and y:
            return  # Diagonals leave the direction unchanged.
        if y < 0:
            self.want_dir = 1
        elif x > 0:
            self.want_dir = 2
        elif y > 0:
            self.want_dir = 3
        elif x < 0:
            self.want_dir = 4

    # --- Drawing ---

    def pattern(self, rows, colour):
        key = (rows, colour)
        surf = self.patterns.get(key)
        if surf is None:
            small = pygame.Surface((8, 8), pygame.SRCALPHA)
            for y, bits in enumerate(rows):
                for x in range(8):
                    if bits & (0x80 >> x):
                        small.set_at((x, y), PALETTE[colour])
            surf = pygame.transform.scale(small, (self.tile, self.tile))
            self.patterns[key] = surf
        return surf

    def blit(self, rows, colour, col, row):
        self.screen.blit(self.pattern(rows, colour),
                         (round(self.board_x + col * self.tile), round(self.board_y + row * self.tile)))

    def draw(self):
        now = pygame.time.get_ticks()
        self.screen.fill(PALETTE[BLACK])
        self.draw_hud()

        # Walls flash white while the cleared-maze fanfare plays.
        wall_colour = WHITE if self.phase == CLEARED and (now // 250) & 1 else LIGHT_BLUE
        for r in range(ROWS):
            for c in range(COLS):
                cell = self.map[r][c]
                if cell == WALL_CELL:
                    self.blit(WALL, wall_colour, c, r)
                elif cell == DOT_CELL:
                    self.blit(DOT, WHITE, c, r)
                elif cell == POWER_CELL:
                    # Power pellets blink during play.
                    if not (self.phase == PLAYING and (now // 200) & 1):
                        self.blit(POWER, WHITE, c, r)
                elif cell == GATE_CELL:
                    self.blit(GATE, WHITE, c, r)

        if self.phase not in (DYING, CLEARED, GAME_OVER):
            for g in reversed(self.ghosts):
                x, y = g.position(now)
                if g.frightened:
                    flash = self.fright_left <= FLASH_STEPS and self.fright_left % 2 == 0
                    self.blit(SCARED, WHITE if flash else DARK_BLUE, x, y)
                else:
                    self.blit(GHOST, g.colour, x, y)

        if self.phase != GAME_OVER:
            x, y = self.player.position(now)
            frame = self.face
            t = self.player.progress(now)
            if self.phase == DYING or (self.phase == PLAYING and 0.5 <= t < 1):
                frame = 0
            self.blit(PLAYER[frame], LIGHT_YELLOW, x, y)

        if self.phase == READY:
            self.draw_centered("READY", LIGHT_YELLOW, self.spawn_r + 2)
        elif self.phase == GAME_OVER:
            self.draw_centered("GAME OVER", LIGHT_RED, self.spawn_r + 2)
            self.draw_centered("N: NEW GAME  Q: QUIT", WHITE, self.spawn_r + 4)

        pygame.display.flip()

    def draw_hud(self):
        width = self.screen.get_width()
        t = self.tile
        red, white = PALETTE[LIGHT_RED], PALETTE[WHITE]
        self.screen.blit(self.hud_font.render("1UP", True, red), (t, t // 8))
        self.screen.blit(self.hud_font.render("%05d" % self.score, True, white), (t, t - t // 8))
        for text, colour, y in (("HIGH SCORE", red, t // 8), ("%05d" % self.high_score, white, t - t // 8)):
            surf = self.hud_font.render(text, True, colour)
            self.screen.blit(surf, ((width - surf.get_width()) // 2, y))
        # Spare lives along the bottom.
        for i in range(min(self.lives - 1, 5)):
            self.blit(PLAYER[4], LIGHT_YELLOW, i * 2, ROWS)

    def draw_centered(self, text, colour, row):
        surf = self.big_font.render(text, True, PALETTE[colour])
        cx = self.screen.get_width() // 2
        cy = self.board_y + row * self.tile + self.tile // 2
        rect = surf.get_rect(center=(cx, cy))
        pygame.draw.rect(self.screen, PALETTE[BLACK], rect.inflate(8, 0))
        self.screen.blit(surf, rect)


def main():
    Game().run()


if __name__ == "__main__":
    main()
