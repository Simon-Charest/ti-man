// ********************************************************
// TI-King: shared maze and game rules
// ********************************************************
//
// Up to four players share one maze with the ghosts. A power pellet lets its
// eater swallow ghosts and rival players for a while; unpowered players bounce
// off each other. The last player standing wins the round, and the first to
// win WINS_TO_CROWN rounds is crowned TI-King. With one player it is a
// survival game: three lives, and the maze refills when it is cleared.
//
// The server runs the simulation, one step every STEP_MS, and sends
// snapshot() to every browser. This file loads in Node (require) and in the
// browser (window.TIKing), so both sides share the maze and the constants.

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TIKing = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MAZE = [
    "###########################",
    "#.....#......o......#.....#",
    "#.###.#.#####.#####.#.###.#",
    "#.###.#.#####.#####.#.###.#",
    "#.........................#",
    "#.###.###.###.###.###.###.#",
    "#...........#.#...........#",
    "#####.#####.#.#.#####.#####",
    "#####.................#####",
    "#####.####.##-##.####.#####",
    "   o .####.#GGG#.####. o   ",
    "#####.####.#####.####.#####",
    "#####.................#####",
    "#####.#####.#.#.#####.#####",
    "#...........#.#...........#",
    "#.###.###.###.###.###.###.#",
    "#.........................#",
    "#.###.#.#####.#####.#.###.#",
    "#.###.#.#####.#####.#.###.#",
    "#.....#......o......#.....#",
    "###########################",
  ];
  const ROWS = MAZE.length;
  const COLS = MAZE[0].length;
  const EMPTY = 0, WALL = 1, DOT = 2, POWER = 3, GATE = 4;
  const CELL_CODES = { "#": WALL, ".": DOT, "o": POWER, "-": GATE };
  const CELL_CHARS = [" ", "#", ".", "o", "-"];

  const STEP_MS = 140;
  const MAX_PLAYERS = 4;
  const WINS_TO_CROWN = 3;
  const SOLO_LIVES = 3;
  const POWER_STEPS = 50;        // About 7 seconds.
  const FLASH_STEPS = 14;        // Power flashes for its last 2 seconds.
  const READY_STEPS = 22;        // Long enough for the start jingle.
  const RESPAWN_STEPS = 10;
  const DYING_STEPS = 14;
  const ROUND_OVER_STEPS = 28;
  const GAME_OVER_STEPS = 50;
  const GHOST_COUNT = 4;
  const GHOSTS_AT_START = 2;
  const GHOST_EVERY_STEPS = 143; // One more ghost leaves the pen every 20 seconds.
  const DOT_POINTS = 10, POWER_POINTS = 50, GHOST_POINTS = 200, PLAYER_POINTS = 500;

  // Player corners in slot order: yellow, pink, cyan, red.
  const CORNERS = [[1, 1], [1, COLS - 2], [ROWS - 2, 1], [ROWS - 2, COLS - 2]];
  const START_FACE = [2, 4, 2, 4];
  const GHOST_CORNERS = [[0, COLS - 1], [0, 0], [ROWS - 1, COLS - 1], [ROWS - 1, 0]];

  // Up, right, down, left; ghosts break ties in up/left/down/right order.
  const DR = [0, -1, 0, 1, 0];
  const DC = [0, 0, 1, 0, -1];
  const TIE_ORDER = [1, 4, 3, 2];
  // Scatter/chase phase lengths in steps; even phases scatter, then chase forever.
  const PHASE_STEPS = [20, 60, 20, 60, 15, 60, 15];
  const PEN = 0, EXITING = 1, ACTIVE = 2;

  const reverse = (d) => (d === 0 ? 0 : ((d + 1) % 4) + 1);
  const wrapCol = (c) => (c < 0 ? COLS - 1 : c >= COLS ? 0 : c);
  const randInt = (n) => Math.floor(Math.random() * n);

  // Where the pen, its gate and the ghosts' spawn tiles are.
  const SPAWNS = [];
  let GATE_R = 0, GATE_C = 0;
  MAZE.forEach((line, r) => {
    [...line].forEach((ch, c) => {
      if (ch === "G") SPAWNS.push([r, c]);
      if (ch === "-") { GATE_R = r; GATE_C = c; }
    });
  });
  const SPAWN_ORDER = [1, 0, 2, 1];

  class Match {
    // slots: the player slots (0-3) taking part, in any order.
    constructor(slots) {
      this.solo = slots.length === 1;
      this.players = slots.map((slot) => ({
        slot, r: 0, c: 0, prevR: 0, prevC: 0, dir: 0, want: 0, face: START_FACE[slot],
        moved: false, alive: true, gone: false, power: 0, chain: 0,
        score: 0, wins: 0, lives: SOLO_LIVES, dieTick: -1000,
      }));
      this.ghosts = Array.from({ length: GHOST_COUNT }, (_, index) => ({
        index, r: 0, c: 0, dir: 1, state: PEN, frightened: false, releaseStep: 0,
      }));
      this.map = Array.from({ length: ROWS }, () => new Array(COLS).fill(EMPTY));
      this.tick = 0;
      this.round = 0;
      this.events = [];
      this.winner = -1;
      this.king = -1;
      this.startRound();
    }

    player(slot) {
      return this.players.find((p) => p.slot === slot);
    }

    // --- Setup ---

    startRound() {
      this.round++;
      this.winner = -1;
      this.loadMaze();
      for (const p of this.players) {
        p.alive = !p.gone;
        p.dieTick = -1000;
      }
      this.resetActors();
      this.phase = "ready";
      this.timer = READY_STEPS;
      this.jingle = true;
    }

    loadMaze() {
      this.remaining = 0;
      MAZE.forEach((line, r) => {
        [...line].forEach((ch, c) => {
          const cell = CELL_CODES[ch] || EMPTY;
          if (cell === DOT || cell === POWER) this.remaining++;
          this.map[r][c] = cell;
        });
      });
    }

    resetActors() {
      for (const p of this.players) {
        [p.r, p.c] = CORNERS[p.slot];
        p.prevR = p.r; p.prevC = p.c;
        p.dir = 0; p.want = 0;
        p.face = START_FACE[p.slot];
        p.power = 0; p.chain = 0;
        p.moved = false;
      }
      for (const g of this.ghosts) {
        [g.r, g.c] = SPAWNS[SPAWN_ORDER[g.index]];
        g.dir = 1;
        g.state = PEN;
        g.frightened = false;
        g.releaseStep = g.index * 8;
      }
      this.roundStep = 0;
      this.ghostLimit = GHOSTS_AT_START;
      this.modeIndex = 0;
      this.modeLeft = PHASE_STEPS[0];
    }

    // --- Commands from the room ---

    setWant(slot, d) {
      const p = this.player(slot);
      if (p && d >= 1 && d <= 4) p.want = d;
    }

    // A player left for good: out of this round and every later one.
    drop(slot) {
      const p = this.player(slot);
      if (!p || p.gone) return;
      p.gone = true;
      p.alive = false;
      if (this.phase === "over" || this.phase === "end") return;
      const left = this.players.filter((x) => !x.gone);
      if (this.solo || left.length === 0) {
        this.phase = "end";
      } else if (left.length === 1) {
        this.crown(left[0].slot);
      }
    }

    crown(slot) {
      this.king = slot;
      this.phase = "over";
      this.timer = GAME_OVER_STEPS;
      this.events.push("king");
    }

    // --- One step of the game ---

    update() {
      this.events = [];
      this.tick++;
      switch (this.phase) {
        case "ready":
          if (this.jingle) {
            this.events.push("start");
            this.jingle = false;
          }
          if (--this.timer <= 0) this.phase = "playing";
          break;
        case "playing":
          this.play();
          break;
        case "dying":
          if (--this.timer > 0) break;
          if (this.players[0].lives <= 0) {
            this.phase = "over";
            this.timer = GAME_OVER_STEPS;
            this.events.push("gameover");
          } else {
            this.resetActors();
            this.phase = "ready";
            this.timer = RESPAWN_STEPS;
          }
          break;
        case "round":
          if (--this.timer > 0) break;
          if (this.winner >= 0 && this.player(this.winner).wins >= WINS_TO_CROWN) this.crown(this.winner);
          else this.startRound();
          break;
        case "over":
          if (--this.timer <= 0) this.phase = "end";
          break;
      }
    }

    play() {
      this.roundStep++;
      this.updateMode();
      if (this.roundStep % GHOST_EVERY_STEPS === 0 && this.ghostLimit < GHOST_COUNT) this.ghostLimit++;

      let powered = false;
      for (const p of this.players) {
        if (p.power > 0) p.power--;
        if (p.alive && p.power > 0) powered = true;
      }
      if (!powered) for (const g of this.ghosts) g.frightened = false;

      this.movePlayers();
      this.resolvePlayers();
      this.eatCells();
      this.collideGhosts();
      if (this.phase !== "playing") return;
      this.moveGhosts();
      this.collideGhosts();
      if (this.phase !== "playing") return;
      this.releaseGhosts();

      if (this.remaining === 0) {
        this.loadMaze();
        this.events.push("clear");
      }
      if (!this.solo) this.checkRoundEnd();
    }

    updateMode() {
      if (this.modeIndex >= PHASE_STEPS.length) return;
      if (--this.modeLeft > 0) return;
      this.modeIndex++;
      if (this.modeIndex < PHASE_STEPS.length) this.modeLeft = PHASE_STEPS[this.modeIndex];
      // Ghosts reverse when the phase changes.
      for (const g of this.ghosts) {
        if (g.state === ACTIVE && !g.frightened) g.dir = reverse(g.dir);
      }
    }

    get scatter() {
      return this.modeIndex < PHASE_STEPS.length && this.modeIndex % 2 === 0;
    }

    cell(r, c) {
      if (r < 0 || r >= ROWS) return WALL;
      return this.map[r][wrapCol(c)];
    }

    playerOpen(r, c) {
      const cell = this.cell(r, c);
      return cell !== WALL && cell !== GATE;
    }

    movePlayers() {
      for (const p of this.players) {
        p.prevR = p.r; p.prevC = p.c;
        p.moved = false;
        if (!p.alive) continue;
        const w = p.want;
        if (w && this.playerOpen(p.r + DR[w], p.c + DC[w])) p.dir = w;
        const d = p.dir;
        if (!d) continue;
        const r = p.r + DR[d], c = wrapCol(p.c + DC[d]);
        if (!this.playerOpen(r, c)) continue;
        p.r = r; p.c = c;
        p.face = d;
        p.moved = true;
      }
    }

    // Players on the same tile, or two that swapped tiles head-on, meet: a
    // powered one eats an unpowered one, the one with more power left wins
    // between two powered ones, and otherwise both bounce back.
    resolvePlayers() {
      for (let pass = 0; pass < MAX_PLAYERS; pass++) {
        let bounced = false;
        for (let i = 0; i < this.players.length; i++) {
          for (let j = i + 1; j < this.players.length; j++) {
            const a = this.players[i], b = this.players[j];
            if (!a.alive || !b.alive) continue;
            const same = a.r === b.r && a.c === b.c;
            const swapped = a.r === b.prevR && a.c === b.prevC && b.r === a.prevR && b.c === a.prevC &&
              (a.moved || b.moved);
            if (!same && !swapped) continue;
            if (a.power > b.power) this.eatPlayer(a, b);
            else if (b.power > a.power) this.eatPlayer(b, a);
            else {
              this.bounce(a);
              this.bounce(b);
              this.events.push("bump");
              bounced = true;
            }
          }
        }
        if (!bounced) break;
      }
    }

    bounce(p) {
      if (p.moved) {
        p.r = p.prevR; p.c = p.prevC;
        p.moved = false;
      }
      p.dir = reverse(p.dir);
      p.want = p.dir;
      if (p.dir) p.face = p.dir;
    }

    eatPlayer(eater, victim) {
      victim.alive = false;
      victim.power = 0;
      victim.dieTick = this.tick;
      eater.score += PLAYER_POINTS;
      this.events.push("eatplayer");
    }

    eatCells() {
      for (const p of this.players) {
        if (!p.alive || !p.moved) continue;
        const cell = this.map[p.r][p.c];
        if (cell === DOT) {
          this.map[p.r][p.c] = EMPTY;
          this.remaining--;
          p.score += DOT_POINTS;
          this.events.push("chomp");
        } else if (cell === POWER) {
          this.map[p.r][p.c] = EMPTY;
          this.remaining--;
          p.score += POWER_POINTS;
          p.power = POWER_STEPS;
          p.chain = 0;
          for (const g of this.ghosts) {
            if (g.state !== PEN) {
              g.frightened = true;
              g.dir = reverse(g.dir);
            }
          }
          this.events.push("power");
        }
      }
    }

    moveGhosts() {
      for (const g of this.ghosts) {
        if (g.state === PEN) continue;
        if (g.state === EXITING) {
          if (g.c !== GATE_C) g.c += Math.sign(GATE_C - g.c);
          else g.r--;
          if (g.r < GATE_R) {
            g.state = ACTIVE;
            g.dir = g.index % 2 ? 2 : 4;
          }
          continue;
        }
        // Frightened ghosts move at half speed.
        if (g.frightened && this.roundStep & 1) continue;

        const [tr, tc] = this.target(g);
        const back = reverse(g.dir);
        let best = 0, bestDist = Infinity;
        for (const allowBack of [false, true]) {
          for (const d of TIE_ORDER) {
            if (d === back && !allowBack) continue;
            const r = g.r + DR[d], c = wrapCol(g.c + DC[d]);
            const cell = this.cell(r, c);
            if (cell === WALL || cell === GATE) continue;
            const dist = (tr - r) ** 2 + (tc - c) ** 2;
            if (dist < bestDist) { best = d; bestDist = dist; }
          }
          if (best) break;
        }
        if (!best) continue;
        g.dir = best;
        g.r += DR[best];
        g.c = wrapCol(g.c + DC[best]);
      }
    }

    // Each ghost hunts the nearest player without power, each in its own way.
    target(g) {
      if (g.frightened) return [randInt(ROWS), randInt(COLS)];
      if (this.scatter) return GHOST_CORNERS[g.index];
      let p = null, best = Infinity;
      for (const x of this.players) {
        if (!x.alive || x.power > 0) continue;
        const dist = (x.r - g.r) ** 2 + (x.c - g.c) ** 2;
        if (dist < best) { p = x; best = dist; }
      }
      if (!p) return [randInt(ROWS), randInt(COLS)];
      const d = p.dir || p.face;
      switch (g.index) {
        case 0: // Straight at the player.
          return [p.r, p.c];
        case 1: // Four tiles ahead of it.
          return [p.r + 4 * DR[d], p.c + 4 * DC[d]];
        case 2: // Two tiles ahead of it.
          return [p.r + 2 * DR[d], p.c + 2 * DC[d]];
        default: // Chases from far away and retreats to its corner when close.
          return best > 64 ? [p.r, p.c] : GHOST_CORNERS[g.index];
      }
    }

    releaseGhosts() {
      if (this.players.some((p) => p.alive && p.power > 0)) return;
      if (this.ghosts.some((g) => g.state === EXITING)) return; // One at a time through the gate.
      const out = this.ghosts.filter((g) => g.state !== PEN).length;
      if (out >= this.ghostLimit) return;
      const g = this.ghosts.find((x) => x.state === PEN && this.roundStep >= x.releaseStep);
      if (g) g.state = EXITING;
    }

    collideGhosts() {
      for (const p of this.players) {
        if (!p.alive) continue;
        for (const g of this.ghosts) {
          if (g.state === PEN || g.r !== p.r || g.c !== p.c) continue;
          if (g.frightened || p.power > 0) {
            p.score += GHOST_POINTS << Math.min(p.chain, 3);
            p.chain++;
            g.frightened = false;
            g.state = PEN;
            [g.r, g.c] = SPAWNS[SPAWN_ORDER[g.index]];
            g.releaseStep = this.roundStep + 8;
            this.events.push("ghost");
            continue;
          }
          this.kill(p);
          if (this.solo) return;
          break;
        }
      }
    }

    kill(p) {
      p.power = 0;
      p.dieTick = this.tick;
      this.events.push("death");
      if (this.solo) {
        p.lives--;
        this.phase = "dying";
        this.timer = DYING_STEPS;
      } else {
        p.alive = false;
      }
    }

    checkRoundEnd() {
      const alive = this.players.filter((p) => p.alive);
      if (alive.length > 1) return;
      this.winner = alive.length ? alive[0].slot : -1;
      if (alive.length) alive[0].wins++;
      this.phase = "round";
      this.timer = ROUND_OVER_STEPS;
      this.events.push("round");
    }

    // --- What the browsers draw ---

    snapshot() {
      let power = 0;
      for (const p of this.players) if (p.alive && p.power > power) power = p.power;
      return {
        t: "state",
        tick: this.tick,
        phase: this.phase,
        round: this.round,
        solo: this.solo,
        maze: this.map.map((row) => row.map((cell) => CELL_CHARS[cell]).join("")).join(""),
        players: this.players.map((p) => ({
          slot: p.slot, r: p.r, c: p.c, face: p.face, alive: p.alive, gone: p.gone,
          power: p.power, score: p.score, wins: p.wins, lives: p.lives, died: this.tick - p.dieTick,
        })),
        ghosts: this.ghosts.map((g) => ({ r: g.r, c: g.c, out: g.state !== PEN, scared: g.frightened })),
        power,
        winner: this.winner,
        king: this.king,
        events: this.events,
      };
    }
  }

  return {
    MAZE, ROWS, COLS, EMPTY, WALL, DOT, POWER, GATE, CELL_CODES,
    STEP_MS, MAX_PLAYERS, WINS_TO_CROWN, SOLO_LIVES, POWER_STEPS, FLASH_STEPS,
    CORNERS, START_FACE, DR, DC,
    Match,
  };
});
