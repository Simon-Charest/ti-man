<?php
// ********************************************************
// TI-Man: Pac-Man Clone for TI-99/4A (PHP terminal version)
// ********************************************************
//
// A PHP port of the TI-99/4A game that plays in a terminal, drawn with
// coloured characters, two per tile. It uses the same 22-by-17 maze, ghost
// rules, scoring and sound effects as the other versions, moving one tile per
// step like the TI versions.
//
// Run:  php src/TI-Man.php   (on Windows: scripts\run-php.ps1, which enables FFI)
// Keys: W A S D or arrow keys move, N new game, Q or Esc quit.
//
// Windows needs PHP's FFI extension to read keys without Enter and to play
// sound through winmm; macOS and Linux use stty and play no sound.

declare(strict_types=1);

const MAZE = [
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
];
const ROWS = 22;
const COLS = 17;
const EMPTY_CELL = 0, WALL_CELL = 1, DOT_CELL = 2, POWER_CELL = 3, GATE_CELL = 4;

const STEP_MS = 140;
const FRIGHT_STEPS = 40, FLASH_STEPS = 10;
// Up, right, down, left; ghosts break ties in up/left/down/right order.
const DR = [0, -1, 0, 1, 0];
const DC = [0, 0, 1, 0, -1];
const TIE_ORDER = [1, 4, 3, 2];
// Scatter/chase phase lengths in steps; even phases scatter, then chase forever.
const PHASE_STEPS = [20, 60, 20, 60, 15, 60, 15];

const READY = 0, PLAYING = 1, DYING = 2, CLEARED = 3, GAME_OVER = 4;
const PEN = 0, EXITING = 1, ACTIVE = 2;

// TMS9918A colours used by the game.
const BLACK = [0x00, 0x00, 0x00];
const DARK_BLUE = [0x54, 0x55, 0xED];
const LIGHT_BLUE = [0x7D, 0x76, 0xFC];
const CYAN = [0x42, 0xEB, 0xF5];
const LIGHT_RED = [0xFF, 0x79, 0x78];
const DARK_YELLOW = [0xD4, 0xC1, 0x54];
const LIGHT_YELLOW = [0xE6, 0xCE, 0x80];
const MAGENTA = [0xC9, 0x5B, 0xBA];
const WHITE = [0xFF, 0xFF, 0xFF];

// Sound: effect tables of (divider, ticks) pairs after a priority, as in the
// assembly version. Frequency = 111861 / divider; one tick is 8 ms.
const CHOMP1 = [1, 215, 2, 256, 2, 304, 2, 362, 2, 430, 2];
const CHOMP2 = [1, 430, 2, 362, 2, 304, 2, 256, 2, 215, 2];
const POWER_UP = [2, 285, 6, 214, 6, 170, 6, 143, 6, 107, 10];
const GHOST_EATEN = [3, 508, 1, 443, 1, 385, 1, 335, 1, 292, 1, 254, 1, 221, 1, 193, 1,
    168, 1, 146, 1, 127, 1, 111, 1, 96, 1, 84, 1, 73, 1, 64, 1, 64, 8];
const DEATH = [4,
    124, 2, 133, 2, 143, 2, 154, 2, 165, 2, 178, 2,
    141, 2, 152, 2, 163, 2, 175, 2, 188, 2, 202, 2,
    160, 2, 172, 2, 185, 2, 199, 2, 213, 2, 229, 2,
    182, 2, 196, 2, 210, 2, 226, 2, 243, 2, 261, 2,
    207, 2, 223, 2, 239, 2, 257, 2, 276, 2, 296, 2,
    236, 2, 253, 2, 272, 2, 292, 2, 313, 2, 336, 2,
    268, 2, 287, 2, 309, 2, 331, 2, 356, 2, 382, 2,
    304, 2, 327, 2, 351, 2, 377, 2, 405, 2, 434, 2,
    0, 10, 621, 10, 0, 6, 746, 16];
const START = [4, 214, 18, 170, 18, 143, 18, 107, 36, 0, 4, 143, 18, 127, 18, 113, 18, 107, 54];
const CLEAR = [4, 170, 14, 143, 14, 107, 14, 85, 14, 107, 60];
const GAME_OVER_TUNE = [4, 427, 38, 570, 38, 854, 88];
const TICK_MS = 8;

function duration_ms(array $effect): int
{
    $ticks = 0;
    for ($i = 2; $i < count($effect); $i += 2) {
        $ticks += $effect[$i];
    }
    return $ticks * TICK_MS;
}

function now_ms(): int
{
    return intdiv(hrtime(true), 1_000_000);
}

function reverse_dir(int $d): int
{
    return $d === 0 ? 0 : ($d + 1) % 4 + 1;
}

function wrap_col(int $c): int
{
    return $c < 0 ? COLS - 1 : ($c >= COLS ? 0 : $c);
}

/** Keyboard input without Enter: FFI to the C runtime on Windows, stty elsewhere. */
final class Keyboard
{
    private ?FFI $crt = null;
    private ?string $stty = null;

    public function __construct()
    {
        if (PHP_OS_FAMILY === 'Windows') {
            if (!class_exists('FFI')) {
                fwrite(STDERR, "TI-Man needs PHP's FFI extension on Windows.\n"
                    . "Run it with: php -d extension=ffi -d ffi.enable=true src/TI-Man.php\n");
                exit(1);
            }
            $this->crt = FFI::cdef('int _kbhit(void); int _getch(void);', 'msvcrt.dll');
        } else {
            $this->stty = trim((string) shell_exec('stty -g'));
            shell_exec('stty -icanon -echo min 0 time 0');
            stream_set_blocking(STDIN, false);
        }
    }

    public function restore(): void
    {
        if ($this->stty !== null && $this->stty !== '') {
            shell_exec('stty ' . escapeshellarg($this->stty));
        }
    }

    /** @return string[] Keys pressed since the last call: 'up', 'right', 'down', 'left', or a lowercase letter. */
    public function read(): array
    {
        $keys = [];
        if ($this->crt !== null) {
            while ($this->crt->_kbhit()) {
                $ch = $this->crt->_getch();
                if ($ch === 0 || $ch === 224) {
                    $code = $this->crt->_getch();
                    $keys[] = [72 => 'up', 77 => 'right', 80 => 'down', 75 => 'left'][$code] ?? '';
                } else {
                    $keys[] = $ch === 27 ? 'esc' : strtolower(chr($ch));
                }
            }
            return $keys;
        }
        $data = (string) fread(STDIN, 64);
        $i = 0;
        while ($i < strlen($data)) {
            if ($data[$i] === "\e" && substr($data, $i + 1, 1) === '[' && $i + 2 < strlen($data)) {
                $keys[] = ['A' => 'up', 'C' => 'right', 'B' => 'down', 'D' => 'left'][$data[$i + 2]] ?? '';
                $i += 3;
            } else {
                $keys[] = $data[$i] === "\e" ? 'esc' : strtolower($data[$i]);
                $i++;
            }
        }
        return $keys;
    }
}

/**
 * Sound effects through winmm's PlaySound on Windows: each effect is rendered
 * once as a square-wave WAV in memory. PlaySound plays one sound at a time, so
 * this version has no background siren.
 */
final class Sound
{
    private const RATE = 22050;
    private const CLOCK = 111861.0;
    private ?FFI $winmm = null;
    /** @var array<string, FFI\CData> */
    private array $cache = [];
    private int $priority = 0;
    private int $until = 0;

    public function __construct()
    {
        if (PHP_OS_FAMILY === 'Windows' && class_exists('FFI')) {
            try {
                $this->winmm = FFI::cdef(
                    'int PlaySoundA(const char *sound, void *module, unsigned int flags);', 'winmm.dll');
            } catch (Throwable $e) {
                $this->winmm = null;
            }
        }
    }

    public function play(array $effect): void
    {
        if ($this->winmm === null) {
            return;
        }
        $now = now_ms();
        if ($now < $this->until && $effect[0] < $this->priority) {
            return;
        }
        $key = implode(',', $effect);
        if (!isset($this->cache[$key])) {
            $wav = $this->render($effect);
            // A buffer that outlives the call, because the sound plays asynchronously.
            $buffer = $this->winmm->new('char[' . strlen($wav) . ']', false);
            FFI::memcpy($buffer, $wav, strlen($wav));
            $this->cache[$key] = $buffer;
        }
        // SND_ASYNC | SND_NODEFAULT | SND_MEMORY
        $this->winmm->PlaySoundA($this->cache[$key], null, 0x0001 | 0x0002 | 0x0004);
        $this->priority = $effect[0];
        $this->until = $now + duration_ms($effect);
    }

    public function silence(): void
    {
        if ($this->winmm !== null) {
            $this->winmm->PlaySoundA(null, null, 0);
        }
        $this->until = 0;
    }

    private function render(array $effect): string
    {
        $perTick = self::RATE * TICK_MS / 1000;
        $samples = '';
        $phase = 0.0;
        for ($i = 1; $i < count($effect); $i += 2) {
            $divider = $effect[$i];
            $count = (int) round($effect[$i + 1] * $perTick);
            $step = $divider > 0 ? self::CLOCK / $divider / self::RATE : 0.0;
            for ($n = 0; $n < $count; $n++) {
                if ($divider > 0) {
                    $samples .= pack('v', $phase < 0.5 ? 5200 : -5200 & 0xFFFF);
                    $phase += $step;
                    if ($phase >= 1) {
                        $phase -= 1;
                    }
                } else {
                    $samples .= "\0\0";
                }
            }
        }
        $size = strlen($samples);
        return 'RIFF' . pack('V', 36 + $size) . 'WAVEfmt '
            . pack('VvvVVvv', 16, 1, 1, self::RATE, self::RATE * 2, 2, 16)
            . 'data' . pack('V', $size) . $samples;
    }
}

final class Actor
{
    public int $r = 0;
    public int $c = 0;
    public int $dir = 0;
    // Ghost fields.
    public array $colour = WHITE;
    public int $cornerR = 0;
    public int $cornerC = 0;
    public int $state = PEN;
    public bool $frightened = false;
    public int $releaseStep = 0;
    public int $prevR = 0;
    public int $prevC = 0;
}

final class Game
{
    private array $map = [];
    private Actor $player;
    /** @var Actor[] */
    private array $ghosts = [];
    private Keyboard $keyboard;
    private Sound $sound;
    private string $highScorePath;
    private int $highScore;
    private bool $highScoreDirty = false;

    private int $score = 0;
    private int $lives = 3;
    private int $remaining = 0;
    private int $startR = 0, $startC = 0, $spawnR = 0, $spawnC = 0;
    private int $wantDir = 0, $face = 2;
    private int $stepCount = 0, $frightLeft = 0, $eatCount = 0, $modeIndex = 0, $modeLeft = 0;
    private bool $chompToggle = false;
    private bool $mouthOpen = true;
    private int $phase = READY;
    private int $phaseUntil = 0, $nextStep = 0;
    private bool $running = true;

    public function __construct()
    {
        $this->player = new Actor();
        $colours = [LIGHT_RED, MAGENTA, CYAN, DARK_YELLOW];
        $corners = [[0, 16], [0, 0], [21, 16], [21, 0]];
        for ($i = 0; $i < 4; $i++) {
            $g = new Actor();
            $g->colour = $colours[$i];
            [$g->cornerR, $g->cornerC] = $corners[$i];
            $this->ghosts[] = $g;
        }
        // data/high_score.txt in the project folder, shared by all PC versions.
        $this->highScorePath = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'data' . DIRECTORY_SEPARATOR . 'high_score.txt';
        $this->highScore = $this->loadHighScore();
        $this->keyboard = new Keyboard();
        $this->sound = new Sound();
        $this->newGame();
    }

    public function run(): void
    {
        if (PHP_OS_FAMILY === 'Windows') {
            sapi_windows_vt100_support(STDOUT, true);
            sapi_windows_cp_set(65001);
        }
        // Window title, alternate screen, hidden cursor, cleared.
        echo "\e]0;TI-Man\x07\e[?1049h\e[?25l\e[2J";
        try {
            while ($this->running) {
                foreach ($this->keyboard->read() as $key) {
                    $this->handleKey($key);
                }
                $this->update();
                $this->draw();
                usleep(15_000);
            }
        } finally {
            $this->saveHighScore();
            $this->sound->silence();
            $this->keyboard->restore();
            echo "\e[0m\e[?25h\e[?1049l";
        }
    }

    // --- Setup ---

    private function newGame(): void
    {
        $this->score = 0;
        $this->lives = 3;
        $this->loadMaze();
        $this->resetActors();
        $this->startReady(START);
    }

    private function loadMaze(): void
    {
        $this->remaining = 0;
        $codes = ['#' => WALL_CELL, '.' => DOT_CELL, 'o' => POWER_CELL, '-' => GATE_CELL];
        foreach (MAZE as $r => $line) {
            for ($c = 0; $c < COLS; $c++) {
                $ch = $line[$c];
                $cell = $codes[$ch] ?? EMPTY_CELL;
                if ($ch === 'T') {
                    [$this->startR, $this->startC] = [$r, $c];
                } elseif ($ch === 'G') {
                    [$this->spawnR, $this->spawnC] = [$r, $c];
                }
                if ($cell === DOT_CELL || $cell === POWER_CELL) {
                    $this->remaining++;
                }
                $this->map[$r][$c] = $cell;
            }
        }
    }

    private function resetActors(): void
    {
        $p = $this->player;
        [$p->r, $p->c, $p->dir] = [$this->startR, $this->startC, 0];
        $this->wantDir = 0;
        $this->face = 2;
        $this->stepCount = 0;
        $this->frightLeft = 0;
        $this->eatCount = 0;
        $this->modeIndex = 0;
        $this->modeLeft = PHASE_STEPS[0];
        foreach ($this->ghosts as $i => $g) {
            [$g->r, $g->c, $g->prevR, $g->prevC] = [$this->spawnR, $this->spawnC, $this->spawnR, $this->spawnC];
            $g->dir = 1;
            $g->state = PEN;
            $g->frightened = false;
            $g->releaseStep = $i * 8;
        }
    }

    private function startReady(?array $jingle): void
    {
        $this->phase = READY;
        $this->sound->silence();
        $ms = 1200;
        if ($jingle !== null) {
            $this->sound->play($jingle);
            $ms = duration_ms($jingle) + 150;
        }
        $this->phaseUntil = now_ms() + $ms;
    }

    // --- Main loop ---

    private function update(): void
    {
        $now = now_ms();
        switch ($this->phase) {
            case READY:
                if ($now >= $this->phaseUntil) {
                    $this->phase = PLAYING;
                    $this->nextStep = $now;
                }
                break;
            case PLAYING:
                for ($n = 0; $n < 3 && $this->phase === PLAYING && $now >= $this->nextStep; $n++) {
                    $this->nextStep += STEP_MS;
                    $this->step();
                }
                if ($now >= $this->nextStep) {
                    $this->nextStep = $now + STEP_MS;
                }
                break;
            case DYING:
                if ($now >= $this->phaseUntil) {
                    $this->lives--;
                    if ($this->lives <= 0) {
                        $this->phase = GAME_OVER;
                        $this->sound->silence();
                        $this->sound->play(GAME_OVER_TUNE);
                        $this->saveHighScore();
                    } else {
                        $this->resetActors();
                        $this->startReady(null);
                    }
                }
                break;
            case CLEARED:
                if ($now >= $this->phaseUntil) {
                    $this->loadMaze();
                    $this->resetActors();
                    $this->startReady(null);
                }
                break;
        }
    }

    private function step(): void
    {
        $this->stepCount++;
        $this->updateMode();
        if ($this->frightLeft > 0 && --$this->frightLeft === 0) {
            foreach ($this->ghosts as $g) {
                $g->frightened = false;
            }
        }

        [$oldR, $oldC] = [$this->player->r, $this->player->c];
        $this->movePlayer();
        if ($this->collide(-1, -1)) {
            return;
        }
        $this->moveGhosts();
        if ($this->collide($oldR, $oldC)) {
            return;
        }
        $this->releaseGhosts();

        if ($this->remaining === 0) {
            $this->phase = CLEARED;
            $this->sound->silence();
            $this->sound->play(CLEAR);
            $this->phaseUntil = now_ms() + duration_ms(CLEAR) + 600;
        }
    }

    private function updateMode(): void
    {
        if ($this->modeIndex >= count(PHASE_STEPS)) {
            return;
        }
        if (--$this->modeLeft > 0) {
            return;
        }
        $this->modeIndex++;
        if ($this->modeIndex < count(PHASE_STEPS)) {
            $this->modeLeft = PHASE_STEPS[$this->modeIndex];
        }
        // Ghosts reverse when the phase changes.
        foreach ($this->ghosts as $g) {
            if ($g->state === ACTIVE && !$g->frightened) {
                $g->dir = reverse_dir($g->dir);
            }
        }
    }

    private function scatter(): bool
    {
        return $this->modeIndex < count(PHASE_STEPS) && $this->modeIndex % 2 === 0;
    }

    private function cell(int $r, int $c): int
    {
        return $r < 0 || $r >= ROWS ? WALL_CELL : $this->map[$r][wrap_col($c)];
    }

    private function playerOpen(int $r, int $c): bool
    {
        $cell = $this->cell($r, $c);
        return $cell !== WALL_CELL && $cell !== GATE_CELL;
    }

    private function movePlayer(): void
    {
        $p = $this->player;
        $w = $this->wantDir;
        if ($w !== 0 && $this->playerOpen($p->r + DR[$w], $p->c + DC[$w])) {
            $p->dir = $w;
        }
        $d = $p->dir;
        if ($d === 0) {
            return;
        }
        $r = $p->r + DR[$d];
        $c = wrap_col($p->c + DC[$d]);
        if (!$this->playerOpen($r, $c)) {
            return;
        }
        [$p->r, $p->c] = [$r, $c];
        $this->face = $d;
        $this->mouthOpen = !$this->mouthOpen;

        $cell = $this->map[$r][$c];
        if ($cell === DOT_CELL) {
            $this->map[$r][$c] = EMPTY_CELL;
            $this->remaining--;
            $this->addScore(10);
            $this->chompToggle = !$this->chompToggle;
            $this->sound->play($this->chompToggle ? CHOMP1 : CHOMP2);
        } elseif ($cell === POWER_CELL) {
            $this->map[$r][$c] = EMPTY_CELL;
            $this->remaining--;
            $this->addScore(50);
            $this->frightLeft = FRIGHT_STEPS;
            $this->eatCount = 0;
            foreach ($this->ghosts as $g) {
                if ($g->state !== PEN) {
                    $g->frightened = true;
                    $g->dir = reverse_dir($g->dir);
                }
            }
            $this->sound->play(POWER_UP);
        }
    }

    private function moveGhosts(): void
    {
        foreach ($this->ghosts as $g) {
            [$g->prevR, $g->prevC] = [$g->r, $g->c];
            if ($g->state === PEN) {
                continue;
            }
            if ($g->state === EXITING) {
                $g->r--;
                if ($g->r < $this->spawnR - 1) {
                    $g->state = ACTIVE;
                    $g->dir = 4;
                }
                continue;
            }
            // Frightened ghosts move at half speed.
            if ($g->frightened && ($this->stepCount & 1) === 1) {
                continue;
            }

            [$tr, $tc] = $this->target($g);
            $back = reverse_dir($g->dir);
            $best = 0;
            $bestDist = PHP_INT_MAX;
            for ($pass = 0; $pass < 2 && $best === 0; $pass++) {
                foreach (TIE_ORDER as $d) {
                    if ($pass === 0 && $d === $back) {
                        continue;
                    }
                    $r = $g->r + DR[$d];
                    $c = wrap_col($g->c + DC[$d]);
                    $cell = $this->cell($r, $c);
                    if ($cell === WALL_CELL || $cell === GATE_CELL) {
                        continue;
                    }
                    $dist = ($tr - $r) ** 2 + ($tc - $c) ** 2;
                    if ($dist < $bestDist) {
                        [$best, $bestDist] = [$d, $dist];
                    }
                }
            }
            if ($best === 0) {
                continue;
            }
            $g->dir = $best;
            $g->r += DR[$best];
            $g->c = wrap_col($g->c + DC[$best]);
        }
    }

    private function target(Actor $g): array
    {
        if ($g->frightened) {
            return [random_int(0, ROWS - 1), random_int(0, COLS - 1)];
        }
        if ($this->scatter()) {
            return [$g->cornerR, $g->cornerC];
        }
        $p = $this->player;
        $d = $p->dir !== 0 ? $p->dir : $this->face;
        $red = $this->ghosts[0];
        if ($g === $red) { // Red chases the player.
            return [$p->r, $p->c];
        }
        if ($g === $this->ghosts[1]) { // Pink aims four tiles ahead.
            return [$p->r + 4 * DR[$d], $p->c + 4 * DC[$d]];
        }
        if ($g === $this->ghosts[2]) { // Cyan reflects red across a point two tiles ahead.
            $ar = $p->r + 2 * DR[$d];
            $ac = $p->c + 2 * DC[$d];
            return [2 * $ar - $red->r, 2 * $ac - $red->c];
        }
        // Orange chases from far away and retreats to its corner when close.
        if (($p->r - $g->r) ** 2 + ($p->c - $g->c) ** 2 > 64) {
            return [$p->r, $p->c];
        }
        return [$g->cornerR, $g->cornerC];
    }

    private function releaseGhosts(): void
    {
        if ($this->frightLeft > 0) {
            return;
        }
        foreach ($this->ghosts as $g) {
            if ($g->state === EXITING) {
                return; // One at a time through the gate.
            }
        }
        foreach ($this->ghosts as $g) {
            if ($g->state === PEN && $this->stepCount >= $g->releaseStep) {
                $g->state = EXITING;
                return;
            }
        }
    }

    /** Same tile, or (after the ghosts move) the player and a ghost swapped head-on. */
    private function collide(int $oldR, int $oldC): bool
    {
        $p = $this->player;
        foreach ($this->ghosts as $g) {
            if ($g->state === PEN) {
                continue;
            }
            $hit = ($g->r === $p->r && $g->c === $p->c)
                || ($g->r === $oldR && $g->c === $oldC && $g->prevR === $p->r && $g->prevC === $p->c);
            if (!$hit) {
                continue;
            }
            if ($g->frightened) {
                $this->addScore(200 << min($this->eatCount, 3));
                $this->eatCount++;
                $g->frightened = false;
                $g->state = PEN;
                [$g->r, $g->c, $g->prevR, $g->prevC] = [$this->spawnR, $this->spawnC, $this->spawnR, $this->spawnC];
                $g->releaseStep = $this->stepCount + 8;
                $this->sound->play(GHOST_EATEN);
                continue;
            }
            $this->phase = DYING;
            $this->sound->silence();
            $this->sound->play(DEATH);
            $this->phaseUntil = now_ms() + duration_ms(DEATH) + 400;
            return true;
        }
        return false;
    }

    private function addScore(int $points): void
    {
        $this->score += $points;
        if ($this->score > $this->highScore) {
            $this->highScore = $this->score;
            $this->highScoreDirty = true;
        }
    }

    // --- High score file (shared with the other PC versions) ---

    private function loadHighScore(): int
    {
        $text = @file_get_contents($this->highScorePath);
        return $text !== false && ctype_digit(trim($text)) ? (int) trim($text) : 0;
    }

    private function saveHighScore(): void
    {
        if (!$this->highScoreDirty) {
            return;
        }
        $dir = dirname($this->highScorePath);
        if (!is_dir($dir)) {
            @mkdir($dir, 0777, true);
        }
        if (@file_put_contents($this->highScorePath, (string) $this->highScore) !== false) {
            $this->highScoreDirty = false;
        }
    }

    // --- Input ---

    private function handleKey(string $key): void
    {
        switch ($key) {
            case 'w': case 'up': $this->wantDir = 1; break;
            case 'd': case 'right': $this->wantDir = 2; break;
            case 's': case 'down': $this->wantDir = 3; break;
            case 'a': case 'left': $this->wantDir = 4; break;
            case 'n': $this->newGame(); break;
            case 'q': case 'esc': $this->running = false; break;
        }
    }

    // --- Drawing: two characters per tile, 24-bit colour escape codes ---

    private static function fg(array $rgb): string
    {
        return "\e[38;2;{$rgb[0]};{$rgb[1]};{$rgb[2]}m";
    }

    private static function bg(array $rgb): string
    {
        return "\e[48;2;{$rgb[0]};{$rgb[1]};{$rgb[2]}m";
    }

    private function draw(): void
    {
        $now = now_ms();
        $grid = [];

        // Walls flash white while the cleared-maze fanfare plays.
        $wall = $this->phase === CLEARED && intdiv($now, 250) % 2 === 1 ? WHITE : LIGHT_BLUE;
        $powerHidden = $this->phase === PLAYING && intdiv($now, 200) % 2 === 1;
        for ($r = 0; $r < ROWS; $r++) {
            for ($c = 0; $c < COLS; $c++) {
                switch ($this->map[$r][$c]) {
                    case WALL_CELL: $grid[$r][$c] = self::bg($wall) . '  '; break;
                    case DOT_CELL: $grid[$r][$c] = self::bg(BLACK) . self::fg(WHITE) . '▗▖'; break;
                    case POWER_CELL:
                        // Power pellets blink during play.
                        $grid[$r][$c] = self::bg(BLACK) . ($powerHidden ? '  ' : self::fg(WHITE) . '▐▌');
                        break;
                    case GATE_CELL: $grid[$r][$c] = self::bg(BLACK) . self::fg(WHITE) . '━━'; break;
                    default: $grid[$r][$c] = self::bg(BLACK) . '  ';
                }
            }
        }

        if (!in_array($this->phase, [DYING, CLEARED, GAME_OVER], true)) {
            for ($i = 3; $i >= 0; $i--) {
                $g = $this->ghosts[$i];
                if ($g->frightened) {
                    $flash = $this->frightLeft <= FLASH_STEPS && $this->frightLeft % 2 === 0;
                    $grid[$g->r][$g->c] = self::bg($flash ? WHITE : DARK_BLUE) . self::fg($flash ? LIGHT_RED : WHITE) . '~~';
                } else {
                    $grid[$g->r][$g->c] = self::bg($g->colour) . self::fg(BLACK) . 'oo';
                }
            }
        }

        if ($this->phase !== GAME_OVER) {
            $p = $this->player;
            $closed = $this->phase === DYING || ($this->phase === PLAYING && !$this->mouthOpen);
            $mouth = $closed ? '  ' : [1 => '\/', 2 => ' <', 3 => '/\\', 4 => '> '][$this->face];
            $grid[$p->r][$p->c] = self::bg(LIGHT_YELLOW) . self::fg(BLACK) . $mouth;
        }

        $out = "\e[H\e[0m";
        $title = self::fg(LIGHT_RED) . '  1UP' . str_repeat(' ', 10) . 'HIGH SCORE';
        $scores = self::fg(WHITE) . sprintf('  %05d', $this->score) . str_repeat(' ', 12) . sprintf('%05d', $this->highScore);
        $out .= self::bg(BLACK) . $title . "\e[K\n" . self::bg(BLACK) . $scores . "\e[K\n" . self::bg(BLACK) . "\e[K\n";

        $banners = [];
        if ($this->phase === READY) {
            $banners[$this->spawnR + 2] = [LIGHT_YELLOW, 'READY'];
        } elseif ($this->phase === GAME_OVER) {
            $banners[$this->spawnR + 2] = [LIGHT_RED, 'GAME OVER'];
            $banners[$this->spawnR + 4] = [WHITE, 'N: NEW GAME  Q: QUIT'];
        }
        for ($r = 0; $r < ROWS; $r++) {
            if (isset($banners[$r])) {
                [$colour, $text] = $banners[$r];
                $width = COLS * 2;
                $pad = intdiv($width - strlen($text) - 2, 2);
                $line = str_repeat(' ', $pad) . ' ' . $text . ' ' . str_repeat(' ', $width - $pad - strlen($text) - 2);
                $out .= self::bg(BLACK) . '  ' . self::fg($colour) . $line . self::bg(BLACK) . "\e[K\n";
                continue;
            }
            $out .= self::bg(BLACK) . '  ' . implode('', $grid[$r]) . self::bg(BLACK) . "\e[K\n";
        }

        // Spare lives along the bottom.
        $out .= self::bg(BLACK) . '  ';
        for ($i = 0; $i < min($this->lives - 1, 5); $i++) {
            $out .= self::bg(LIGHT_YELLOW) . self::fg(BLACK) . '> ' . self::bg(BLACK) . '  ';
        }
        $out .= "\e[K\e[0m";
        fwrite(STDOUT, $out);
    }
}

(new Game())->run();
