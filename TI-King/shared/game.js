// ********************************************************
// TI-King: shared stages and game rules
// ********************************************************
//
// Up to four players share one maze with the ghosts. A power pellet lets its
// eater swallow ghosts and rival players for a while; players without power
// bounce off each other. The last player standing wins the round and adds one
// to their wins. Rounds go on, with no limit, while at least two players are
// in the game; newcomers join at the start of a round (beforeRound). With one
// player it is a survival game: three lives, and the dots come back when they
// are all eaten.
//
// Every round is played on a stage picked at random among the stages the
// server loads (TI-King's own maze and the pyman stages). Stages wrap at every
// edge: an opening on one side leads to the other.
//
// The server runs the simulation, one step every STEP_MS, and sends
// snapshot() to every browser. This file loads in Node (require) and in the
// browser (window.TIKing), so both sides share the constants.

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TIKing = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // TI-King's own maze, also shown in the lobby.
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
  const EMPTY = 0, WALL = 1, DOT = 2, POWER = 3, GATE = 4, FRUIT = 5;
  const CELL_CODES = { "#": WALL, ".": DOT, "o": POWER, "-": GATE, "f": FRUIT };
  const CELL_CHARS = [" ", "#", ".", "o", "-", "f"];

  // Speeds: a big (powered) player moves a tile every step; a small one sits
  // out one step in PLAYER_REST_EVERY, so big players are 20% faster. Ghosts
  // sit out one step in GHOST_REST_EVERY (80% of a small player's speed), and
  // frightened ones move every other step.
  const STEP_MS = 117;
  const PLAYER_REST_EVERY = 6;
  const PLAYER_STEP_MS = STEP_MS * PLAYER_REST_EVERY / (PLAYER_REST_EVERY - 1); // About 140 ms a tile.
  const GHOST_REST_EVERY = 3;
  const GHOST_STEP_MS = STEP_MS * GHOST_REST_EVERY / (GHOST_REST_EVERY - 1);    // About 175 ms a tile.
  const MAX_PLAYERS = 4;
  const SOLO_LIVES = 3;
  const POWER_STEPS = 60;        // About 7 seconds.
  const FLASH_STEPS = 17;        // Power flashes for its last 2 seconds.
  const READY_STEPS = 27;        // About 3.2 seconds: long enough for the start tune.
  const BUMP_STEPS = 4;          // Steps a bounced player ignores its controls.
  const RESPAWN_STEPS = 12;
  const DYING_STEPS = 17;
  const ROUND_OVER_STEPS = 34;
  const GAME_OVER_STEPS = 60;
  const GHOST_COUNT = 4;
  const GHOSTS_AT_START = 2;
  const GHOST_EVERY_STEPS = 171; // One more ghost leaves the pen every 20 seconds.
  const GHOST_WAIT_STEPS = 10;   // Between ghosts leaving the pen, and after one is eaten.
  // Dots come in batches of short strings at random places; the next batch
  // pops up once the last dot of the one before is eaten.
  const STRING_MIN = 3, STRING_MAX = 7;  // Dots in a string.
  const FLOOR_PER_STRING = 30;           // One string for this much floor.
  const MIN_STRINGS = 3;
  // Now and then a fruit, of a kind picked at random, pops up on a free tile
  // away from the players, and goes again if nobody eats it in time.
  const FRUIT_KINDS = 5;                       // Cherries, strawberry, orange, apple, grapes.
  const FRUIT_STEPS = 85;                      // About 10 seconds on the board.
  const FRUIT_GAP_MIN = 128, FRUIT_GAP_MAX = 256; // 15 to 30 seconds between fruits.
  const FRUIT_AWAY = 4;                        // Tiles from the nearest player, at least.

  // Up, right, down, left; ghosts break ties in up/left/down/right order.
  const DR = [0, -1, 0, 1, 0];
  const DC = [0, 0, 1, 0, -1];
  const TIE_ORDER = [1, 4, 3, 2];
  // Scatter/chase phase lengths in steps; even phases scatter, then chase forever.
  const PHASE_STEPS = [24, 72, 24, 72, 18, 72, 18];
  const PEN = 0, EXITING = 1, ACTIVE = 2;
  const SPAWN_ORDER = [1, 0, 2, 1]; // Ghosts' places in a pen of three tiles.

  const reverse = (d) => (d === 0 ? 0 : ((d + 1) % 4) + 1);
  const wrap = (n, size) => ((n % size) + size) % size;
  const randInt = (n) => Math.floor(Math.random() * n);

  // --- Stages ---

  // A pen without a gate (pyman's "X G X"): every opening into the row of
  // floor around the spawn becomes a gate, so players cannot get in and only
  // ghosts leave. The ghosts go out through the top one.
  function closePen(cells, [gr, gc]) {
    const open = (r, c) => r >= 0 && r < cells.length && c >= 0 && c < cells[r].length && cells[r][c] !== WALL;
    let a = gc, b = gc;
    while (open(gr, a - 1)) a--;
    while (open(gr, b + 1)) b++;
    if (b - a > 4) return null; // A long open row is no pen.
    const openings = [];
    for (let c = a; c <= b; c++) for (const r of [gr - 1, gr + 1]) if (open(r, c)) openings.push([r, c]);
    if (!openings.some(([r]) => r < gr)) return null; // The ghosts need a way out at the top.
    for (const [r, c] of openings) cells[r][c] = GATE;
    return openings.filter(([r]) => r < gr).sort((x, y) => Math.abs(x[1] - gc) - Math.abs(y[1] - gc))[0];
  }

  // A stage from rows of text, in either legend:
  //   TI-King: # wall, . dot, o power pellet, - pen gate, G pen tile; the
  //            players start in the four corners.
  //   pyman:   X wall, . dot, o power pellet, f fruit, G ghost spawn,
  //            1-4 player starts; a space is an empty floor.
  function parseStage(rows, name) {
    if (!Array.isArray(rows) || rows.length < 3) throw new Error(name + ": too few rows");
    const height = rows.length, width = rows[0].length;
    if (rows.some((row) => typeof row !== "string" || row.length !== width)) {
      throw new Error(name + ": rows of different widths");
    }
    const cells = [], starts = [], spawns = [];
    let gate = null, hasPower = false, dots = 0;
    rows.forEach((line, r) => {
      const row = [];
      [...line].forEach((ch, c) => {
        let cell = EMPTY;
        if (ch === "#" || ch === "X") cell = WALL;
        else if (ch === ".") { cell = DOT; dots++; }
        else if (ch === "o") { cell = POWER; hasPower = true; }
        else if (ch === "f") cell = FRUIT;
        else if (ch === "-") { cell = GATE; if (!gate) gate = [r, c]; } // The top gate is the way out.
        else if (ch === "G") spawns.push([r, c]);
        else if (ch >= "1" && ch <= "4") starts[Number(ch) - 1] = [r, c];
        else if (ch !== " ") throw new Error(name + ": unknown tile '" + ch + "'");
        row.push(cell);
      });
      cells.push(row);
    });
    if (!spawns.length) throw new Error(name + ": no ghost spawn (G)");
    if (!gate) gate = closePen(cells, spawns[0]);
    // Player 1 bottom left, 2 bottom right, 3 top right, 4 top left, as in pyman.
    const corners = [[height - 2, 1], [height - 2, width - 2], [1, width - 2], [1, 1]];
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if (!starts[i]) starts[i] = corners[i];
      const [r, c] = starts[i];
      if (cells[r][c] === WALL || cells[r][c] === GATE) throw new Error(name + ": player " + (i + 1) + " starts in a wall");
    }
    // Each player first faces the middle of the stage.
    const faces = starts.map(([, c]) => (c < width / 2 ? 2 : 4));

    // Tiles the players can reach (through the wrapping edges too).
    const open = (r, c) => cells[r][c] !== WALL && cells[r][c] !== GATE;
    const reached = new Set([starts[0].join()]);
    const queue = [starts[0]];
    while (queue.length) {
      const [r, c] = queue.shift();
      for (let d = 1; d <= 4; d++) {
        const nr = wrap(r + DR[d], height), nc = wrap(c + DC[d], width);
        const key = nr + "," + nc;
        if (!open(nr, nc) || reached.has(key)) continue;
        reached.add(key);
        queue.push([nr, nc]);
      }
    }
    for (let i = 1; i < MAX_PLAYERS; i++) {
      if (!reached.has(starts[i].join())) throw new Error(name + ": player " + (i + 1) + " cannot reach player 1");
    }
    // Where dots and power pellets may appear: the floor players can reach,
    // apart from the fruit's tile. The stage's own dots and pellets (those
    // players can reach) are the first batch of each round; after them, and
    // from the start on a stage without any, batches are laid at random.
    const floor = [], layout = [];
    for (let r = 0; r < height; r++) {
      for (let c = 0; c < width; c++) {
        const reachable = reached.has(r + "," + c);
        if (reachable && cells[r][c] !== FRUIT) floor.push([r, c]);
        if (cells[r][c] === DOT || cells[r][c] === POWER) {
          if (reachable) layout.push([r, c, cells[r][c]]);
          cells[r][c] = EMPTY;
        }
      }
    }
    return { name, rows: height, cols: width, cells, starts, faces, spawns, gate, hasPower, dots, floor, layout };
  }

  const DEFAULT_STAGE = parseStage(MAZE, "TI-King");

  // The board that fits every stage, for the browsers' screen.
  function boardSize(stages) {
    return {
      rows: Math.max(...stages.map((s) => s.rows)),
      cols: Math.max(...stages.map((s) => s.cols)),
    };
  }

  // --- The game ---

  class Match {
    // slots: the player slots (0-3) taking part, in any order.
    // stages: the stages to pick from, one at random each round.
    // cpu: the slots, among those, that the computer plays.
    // first: the index of the first round's stage, or -1 for a random one.
    constructor(slots, stages = [DEFAULT_STAGE], cpu = [], first = -1) {
      this.stages = stages.length ? stages : [DEFAULT_STAGE];
      this.firstStage = first;
      this.stageIndex = -1;
      this.solo = slots.length === 1;
      this.players = slots.map((slot) => this.newPlayer(slot));
      for (const p of this.players) p.cpu = cpu.includes(p.slot);
      this.beforeRound = null; // Called before every round after the first.
      this.ghosts = Array.from({ length: GHOST_COUNT }, (_, index) => ({
        index, r: 0, c: 0, dir: 1, state: PEN, frightened: false, releaseStep: 0, safeUntil: 0,
      }));
      this.tick = 0;
      this.round = 0;
      this.events = [];
      this.winner = -1;
      this.startRound();
    }

    newPlayer(slot) {
      return {
        slot, r: 0, c: 0, prevR: 0, prevC: 0, dir: 0, want: 0, late: 0, face: 2,
        moved: false, alive: true, gone: false, power: 0,
        wins: 0, lives: SOLO_LIVES, dieTick: -1000, cpu: false, bumped: 0,
      };
    }

    player(slot) {
      return this.players.find((p) => p.slot === slot);
    }

    // A newcomer in a free slot, from the next round on, with no wins yet.
    // A slot left by someone who quit starts over.
    addPlayer(slot) {
      if (this.solo) return false;
      const old = this.player(slot);
      if (old && !old.gone) return false;
      const p = this.newPlayer(slot);
      if (old) this.players[this.players.indexOf(old)] = p;
      else this.players.push(p);
      return true;
    }

    // Takes a player out of the game between rounds: one who left, or the
    // computer making room for a newcomer. Its slot is free again.
    removePlayer(slot) {
      const i = this.players.findIndex((p) => p.slot === slot);
      if (i >= 0) this.players.splice(i, 1);
    }

    // The players still in the game.
    get present() {
      return this.players.filter((p) => !p.gone);
    }

    // --- Setup ---

    // A new stage every round, never the same one twice in a row.
    pickStage() {
      let index = randInt(this.stages.length);
      if (this.round === 1 && this.firstStage >= 0 && this.firstStage < this.stages.length) {
        index = this.firstStage;
      } else if (this.stages.length > 1 && index === this.stageIndex) {
        index = (index + 1 + randInt(this.stages.length - 1)) % this.stages.length;
      }
      this.stageIndex = index;
      this.stage = this.stages[index];
    }

    startRound() {
      this.round++;
      this.winner = -1;
      this.pickStage();
      this.fruit = null; // The last round's fruit went with its maze.
      this.loadMaze();
      for (const p of this.players) {
        p.alive = !p.gone;
        p.dieTick = -1000;
      }
      this.resetActors();
      this.phase = "ready";
      this.timer = READY_STEPS;
      this.jingle = this.round === 1;   // The start tune plays once, at the start of the game.
    }

    loadMaze() {
      this.map = this.stage.cells.map((row) => row.slice());
      this.dotsLeft = 0;
      // The stage's own dots and pellets first, if it has any (see parseStage).
      if (this.stage.layout && this.stage.layout.length) {
        for (const [r, c, cell] of this.stage.layout) {
          this.map[r][c] = cell;
          if (cell === DOT) this.dotsLeft++;
        }
      } else {
        this.layDots(false);
      }
    }

    // A new batch: a few strings of dots, each running straight along a
    // corridor from a random tile, and a power pellet at the end of one of
    // them unless one is still waiting on the board.
    layDots(announce = true) {
      const floor = this.stage.floor;
      const free = (r, c) => this.map[r][c] === EMPTY && !this.players.some((p) => p.alive && p.r === r && p.c === c);
      const strings = Math.max(MIN_STRINGS, Math.round(floor.length / FLOOR_PER_STRING));
      const ends = [];
      for (let n = 0, tries = 0; n < strings && tries < strings * 20; tries++) {
        let [r, c] = floor[randInt(floor.length)];
        if (!free(r, c)) continue;
        const dirs = [1, 2, 3, 4].filter((d) => {
          const [nr, nc] = this.next(r, c, d);
          return this.playerOpen(nr, nc);
        });
        const d = dirs.length ? dirs[randInt(dirs.length)] : 0;
        const length = STRING_MIN + randInt(STRING_MAX - STRING_MIN + 1);
        let laid = 0;
        while (laid < length && free(r, c)) {
          this.map[r][c] = DOT;
          this.dotsLeft++;
          laid++;
          ends.push([r, c, laid === length]);
          if (!d) break;
          [r, c] = this.next(r, c, d);
          if (!this.playerOpen(r, c)) break;
        }
        n++;
      }
      const hasPower = this.map.some((row) => row.includes(POWER));
      if (!hasPower && ends.length) {
        const lasts = ends.filter((e) => e[2]);
        const [r, c] = (lasts.length ? lasts : ends)[randInt((lasts.length ? lasts : ends).length)];
        this.map[r][c] = POWER;
        this.dotsLeft--;
      }
      if (announce && ends.length) this.events.push("pellet");
    }

    spawnTile(g) {
      const spawns = this.stage.spawns;
      const i = this.stage.gate ? SPAWN_ORDER[g.index] : g.index;
      return spawns[i % spawns.length];
    }

    resetActors() {
      for (const p of this.players) {
        [p.r, p.c] = this.stage.starts[p.slot];
        p.prevR = p.r; p.prevC = p.c;
        p.dir = 0; p.want = 0; p.late = 0; p.bumped = 0;
        p.face = this.stage.faces[p.slot];
        p.power = 0;
        p.moved = false;
      }
      for (const g of this.ghosts) {
        [g.r, g.c] = this.spawnTile(g);
        g.dir = 1;
        g.state = PEN;
        g.frightened = false;
        g.releaseStep = g.index * GHOST_WAIT_STEPS;
        g.safeUntil = 0;
      }
      this.removeFruit();
      this.roundStep = 0;
      this.ghostLimit = GHOSTS_AT_START;
      this.modeIndex = 0;
      this.modeLeft = PHASE_STEPS[0];
    }

    // --- Commands from the room ---

    setWant(slot, d) {
      const p = this.player(slot);
      // A bounced player's controls wait for the bounce to finish.
      if (!p || !(d >= 1 && d <= 4) || p.bumped) return;
      p.want = d;
      // A turn pressed at an opening the player has just passed (the key
      // took a moment to get here) is still taken, at the next step, from
      // the tile before.
      p.late = 0;
      if (this.phase === "playing" && p.alive && p.moved && d !== p.dir && d !== reverse(p.dir) &&
          !this.playerOpen(p.r + DR[d], p.c + DC[d]) && this.playerOpen(p.prevR + DR[d], p.prevC + DC[d])) {
        p.late = d;
      }
    }

    // A player left for good. The last one standing wins the round as usual;
    // with nobody left, the game ends.
    drop(slot) {
      const p = this.player(slot);
      if (!p || p.gone) return;
      p.gone = true;
      p.alive = false;
      if (this.phase === "over" || this.phase === "end") return;
      if (this.solo || this.present.length === 0) this.phase = "end";
    }

    // The player with the most wins, or -1 when nobody won or it is a tie.
    get leader() {
      let best = null, tie = false;
      for (const p of this.players) {
        if (p.wins === 0) continue;
        if (!best || p.wins > best.wins) { best = p; tie = false; }
        else if (p.wins === best.wins) tie = true;
      }
      return best && !tie ? best.slot : -1;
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
          if (this.beforeRound) this.beforeRound();
          if (this.present.length < 2) this.phase = "end";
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

      this.updateFruit();
      if (this.dotsLeft <= 0) this.layDots();
      if (!this.solo) this.checkRoundEnd();
    }

    // --- Fruit ---

    // The popped-up fruit, if any, goes; the next one comes after a while.
    removeFruit() {
      const f = this.fruit;
      if (f && this.map && this.map[f.r][f.c] === FRUIT) this.map[f.r][f.c] = EMPTY;
      this.fruit = null;
      this.fruitWait = FRUIT_GAP_MIN + randInt(FRUIT_GAP_MAX - FRUIT_GAP_MIN + 1);
    }

    updateFruit() {
      if (this.fruit) {
        if (--this.fruit.left <= 0) this.removeFruit();
        return;
      }
      if (--this.fruitWait > 0) return;
      const far = (r, c) => this.players.every((p) => !p.alive ||
        Math.abs(p.r - r) + Math.abs(p.c - c) >= FRUIT_AWAY);
      const free = this.stage.floor.filter(([r, c]) => this.map[r][c] === EMPTY && far(r, c));
      if (!free.length) { this.fruitWait = FRUIT_GAP_MIN; return; }
      const [r, c] = free[randInt(free.length)];
      this.map[r][c] = FRUIT;
      this.fruit = { r, c, kind: randInt(FRUIT_KINDS), left: FRUIT_STEPS };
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
      return this.map[wrap(r, this.stage.rows)][wrap(c, this.stage.cols)];
    }

    playerOpen(r, c) {
      const cell = this.cell(r, c);
      return cell !== WALL && cell !== GATE;
    }

    // One tile in direction d, through the edges.
    next(r, c, d) {
      return [wrap(r + DR[d], this.stage.rows), wrap(c + DC[d], this.stage.cols)];
    }

    movePlayers() {
      for (const p of this.players) if (p.bumped > 0) p.bumped--;
      for (const p of this.players) if (p.cpu && p.alive && !p.bumped) this.steerCpu(p);
      for (const p of this.players) {
        // A late turn starts again from the opening (see setWant).
        // A bounce steps it back to where it really was, and nobody else
        // may be standing in the opening.
        const late = p.late && p.late === p.want && p.alive && !p.bumped && p.moved &&
          !this.players.some((o) => o !== p && o.alive && o.r === p.prevR && o.c === p.prevC);
        p.late = 0;
        const fromR = p.r, fromC = p.c;
        if (late) { p.r = p.prevR; p.c = p.prevC; }
        p.prevR = fromR; p.prevC = fromC;
        p.moved = false;
        if (!p.alive) continue;
        const w = p.want;
        if (w && this.playerOpen(p.r + DR[w], p.c + DC[w])) p.dir = w;
        const d = p.dir;
        if (!d) continue;
        // Small players sit out one step in PLAYER_REST_EVERY; big ones never
        // do, nor does a late turn, which would otherwise step back first.
        if (p.power === 0 && !late && this.roundStep % PLAYER_REST_EVERY === 0) continue;
        const [r, c] = this.next(p.r, p.c, d);
        if (!this.playerOpen(r, c)) continue;
        p.r = r; p.c = c;
        p.face = d;
        p.moved = true;
      }
    }

    // --- The computer player ---

    // Each step the computer looks around the maze: it keeps away from
    // ghosts and stronger players, hunts what it can eat while powered, runs
    // for a power pellet when chased, and otherwise eats the nearest dots.
    steerCpu(p) {
      const { rows, cols } = this.stage;
      const key = (r, c) => r * cols + c;
      const powered = p.power > 3;
      const threats = [], prey = [];
      for (const g of this.ghosts) {
        if (!this.touchable(g)) continue;
        if (powered) prey.push([g.r, g.c]);
        else if (!g.frightened) threats.push([g.r, g.c]);
      }
      for (const o of this.players) {
        if (o === p || !o.alive) continue;
        if (o.power > 0 && p.power === 0) threats.push([o.r, o.c]);
        else if (powered && o.power === 0) prey.push([o.r, o.c]);
      }

      // How far each tile is from the nearest threat, up to 4 steps.
      const danger = new Map();
      let wave = threats.filter(([r, c]) => !danger.has(key(r, c)) && danger.set(key(r, c), 0));
      for (let d = 1; d <= 4 && wave.length; d++) {
        const nextWave = [];
        for (const [r, c] of wave) {
          for (let dir = 1; dir <= 4; dir++) {
            const [nr, nc] = this.next(r, c, dir);
            if (!this.playerOpen(nr, nc) || danger.has(key(nr, nc))) continue;
            danger.set(key(nr, nc), d);
            nextWave.push([nr, nc]);
          }
        }
        wave = nextWave;
      }
      const risk = (r, c) => (danger.has(key(r, c)) ? danger.get(key(r, c)) : 9);
      const chased = risk(p.r, p.c) <= 4;

      // Search outward from the player, never through tiles next to a threat.
      const targets = new Set();
      const want = (list) => { for (const [r, c] of list) targets.add(key(r, c)); };
      if (powered) want(prey);
      if (!targets.size || !powered) {
        const food = [];
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const cell = this.map[r][c];
            if (cell === POWER || (!chased && (cell === DOT || cell === FRUIT))) food.push([r, c]);
          }
        }
        want(food);
        if (chased && !targets.size) {
          for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (this.map[r][c] === DOT) targets.add(key(r, c));
        }
      }

      const dirs = [1, 2, 3, 4].sort(() => Math.random() - 0.5);
      const first = new Map([[key(p.r, p.c), 0]]);
      let queue = [[p.r, p.c]], found = 0, best = 0, bestRisk = -1;
      for (let i = 0; i < queue.length && !found; i++) {
        const [r, c] = queue[i];
        for (const dir of dirs) {
          const [nr, nc] = this.next(r, c, dir);
          const k = key(nr, nc);
          if (first.has(k) || !this.playerOpen(nr, nc) || risk(nr, nc) <= 1) continue;
          const d0 = first.get(key(r, c)) || dir;
          first.set(k, d0);
          if (targets.has(k)) { found = d0; break; }
          queue.push([nr, nc]);
        }
      }
      if (!found) {
        // Nothing to go for: the open neighbour farthest from danger.
        for (const dir of dirs) {
          const [nr, nc] = this.next(p.r, p.c, dir);
          if (!this.playerOpen(nr, nc)) continue;
          const away = risk(nr, nc);
          if (away > bestRisk) { bestRisk = away; best = dir; }
        }
        found = best;
      }
      if (found) p.want = found;
    }

    // Players on the same tile, or two that swapped tiles head-on, meet: a
    // big (powered) one eats a small one, and two of the same size both
    // bounce back, away from each other, even one that was standing still.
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
            const bigA = a.power > 0, bigB = b.power > 0;
            if (bigA && !bigB) this.eatPlayer(a, b);
            else if (bigB && !bigA) this.eatPlayer(b, a);
            else {
              const pushA = a.moved ? reverse(a.dir) : b.dir;
              const pushB = b.moved ? reverse(b.dir) : a.dir;
              this.stepBack(a);
              this.stepBack(b);
              this.bounce(a, this.away(b, a) || pushA);
              this.bounce(b, this.away(a, b) || pushB);
              this.events.push("bump");
              bounced = true;
            }
          }
        }
        if (!bounced) break;
      }
    }

    stepBack(p) {
      if (!p.moved) return;
      p.r = p.prevR; p.c = p.prevC;
      p.moved = false;
    }

    // The direction from one player's tile to a neighbouring player's tile
    // (through the edges), or 0 when they are not neighbours.
    away(from, to) {
      for (let d = 1; d <= 4; d++) {
        const [r, c] = this.next(from.r, from.c, d);
        if (r === to.r && c === to.c) return d;
      }
      return 0;
    }

    bounce(p, d) {
      p.dir = d;
      p.want = d;
      p.bumped = BUMP_STEPS;
      if (d) p.face = d;
    }

    eatPlayer(eater, victim) {
      victim.alive = false;
      victim.power = 0;
      victim.dieTick = this.tick;
      this.events.push("eatplayer");
    }

    eatCells() {
      for (const p of this.players) {
        if (!p.alive || !p.moved) continue;
        const cell = this.map[p.r][p.c];
        if (cell === DOT) {
          this.map[p.r][p.c] = EMPTY;
          this.dotsLeft--;
          this.events.push("chomp");
        } else if (cell === FRUIT) {
          if (this.fruit && this.fruit.r === p.r && this.fruit.c === p.c) this.removeFruit();
          this.map[p.r][p.c] = EMPTY;
          this.events.push("fruit");
        } else if (cell === POWER) {
          this.map[p.r][p.c] = EMPTY;
          // Everyone already big starts over with the eater, so all powers
          // run out together.
          for (const o of this.players) if (o.alive && o.power > 0) o.power = POWER_STEPS;
          p.power = POWER_STEPS;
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
      const gate = this.stage.gate;
      for (const g of this.ghosts) {
        if (g.state === PEN) continue;
        if (g.state === EXITING) {
          // Through the gate of a pen, then into the maze.
          if (g.c !== gate[1]) g.c += Math.sign(gate[1] - g.c);
          else g.r--;
          if (g.r < gate[0]) {
            g.state = ACTIVE;
            g.dir = g.index % 2 ? 2 : 4;
          }
          continue;
        }
        if (g.frightened ? this.roundStep & 1 : this.roundStep % GHOST_REST_EVERY === 0) continue;

        const [tr, tc] = this.target(g);
        const back = reverse(g.dir);
        let best = 0, bestDist = Infinity;
        for (const allowBack of [false, true]) {
          for (const d of TIE_ORDER) {
            if (d === back && !allowBack) continue;
            const [r, c] = this.next(g.r, g.c, d);
            const cell = this.map[r][c];
            if (cell === WALL || cell === GATE) continue;
            const dist = (tr - r) ** 2 + (tc - c) ** 2;
            if (dist < bestDist) { best = d; bestDist = dist; }
          }
          if (best) break;
        }
        if (!best) continue;
        g.dir = best;
        [g.r, g.c] = this.next(g.r, g.c, best);
      }
    }

    // Each ghost hunts the nearest player without power, each in its own way.
    target(g) {
      const { rows, cols } = this.stage;
      if (g.frightened) return [randInt(rows), randInt(cols)];
      const corners = [[0, cols - 1], [0, 0], [rows - 1, cols - 1], [rows - 1, 0]];
      if (this.scatter) return corners[g.index];
      let p = null, best = Infinity;
      for (const x of this.players) {
        if (!x.alive || x.power > 0) continue;
        const dist = (x.r - g.r) ** 2 + (x.c - g.c) ** 2;
        if (dist < best) { p = x; best = dist; }
      }
      if (!p) return [randInt(rows), randInt(cols)];
      const d = p.dir || p.face;
      switch (g.index) {
        case 0: // Red: straight at the player.
          return [p.r, p.c];
        case 1: // Pink: four tiles ahead of it.
          return [p.r + 4 * DR[d], p.c + 4 * DC[d]];
        case 2: // Cyan: two tiles ahead of it.
          return [p.r + 2 * DR[d], p.c + 2 * DC[d]];
        default: // Orange: chases from far away and retreats to its corner when close.
          return best > 64 ? [p.r, p.c] : corners[g.index];
      }
    }

    releaseGhosts() {
      if (this.players.some((p) => p.alive && p.power > 0)) return;
      if (this.ghosts.some((g) => g.state === EXITING)) return; // One at a time through the gate.
      const out = this.ghosts.filter((g) => g.state !== PEN).length;
      if (out >= this.ghostLimit) return;
      const g = this.ghosts.find((x) => x.state === PEN && this.roundStep >= x.releaseStep);
      if (!g) return;
      if (this.stage.gate) {
        g.state = EXITING;
        return;
      }
      // A spawn in the open: never on top of a player.
      if (this.players.some((p) => p.alive && Math.abs(p.r - g.r) + Math.abs(p.c - g.c) <= 2)) return;
      g.state = ACTIVE;
      g.dir = TIE_ORDER.find((d) => this.playerOpen(g.r + DR[d], g.c + DC[d])) || 1;
    }

    // A ghost players can run into: one out of the pen, or one waiting at a
    // spawn in the open, except for a moment after it was eaten.
    touchable(g) {
      if (g.state !== PEN) return true;
      return !this.stage.gate && this.roundStep >= g.safeUntil;
    }

    collideGhosts() {
      for (const p of this.players) {
        if (!p.alive) continue;
        for (const g of this.ghosts) {
          if (!this.touchable(g) || g.r !== p.r || g.c !== p.c) continue;
          // A small player and a blue ghost pass through each other.
          if (p.power === 0 && g.frightened) continue;
          if (p.power > 0) {
            g.frightened = false;
            g.state = PEN;
            [g.r, g.c] = this.spawnTile(g);
            g.releaseStep = this.roundStep + GHOST_WAIT_STEPS;
            g.safeUntil = this.roundStep + GHOST_WAIT_STEPS;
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
        stage: this.stage.name,
        rows: this.stage.rows,
        cols: this.stage.cols,
        maze: this.map.map((row) => row.map((cell) => CELL_CHARS[cell]).join("")).join(""),
        players: this.players.map((p) => ({
          slot: p.slot, cpu: p.cpu, r: p.r, c: p.c, face: p.face, alive: p.alive, gone: p.gone,
          power: p.power, wins: p.wins, lives: p.lives, died: this.tick - p.dieTick,
        })),
        ghosts: this.ghosts.map((g) => ({ r: g.r, c: g.c, out: g.state !== PEN, scared: g.frightened })),
        // The popped-up fruit's tile and kind; a stage's own fruit (f) is cherries.
        fruit: this.fruit ? { r: this.fruit.r, c: this.fruit.c, kind: this.fruit.kind } : null,
        power,
        winner: this.winner,
        leader: this.leader,
        events: this.events,
      };
    }
  }

  // What the title screen needs to draw a stage before the game starts.
  function stageView(stage) {
    return {
      name: stage.name, rows: stage.rows, cols: stage.cols,
      maze: stage.cells.map((row) => row.map((cell) => CELL_CHARS[cell]).join("")).join(""),
      starts: stage.starts, faces: stage.faces,
    };
  }

  return {
    MAZE, ROWS: DEFAULT_STAGE.rows, COLS: DEFAULT_STAGE.cols,
    EMPTY, WALL, DOT, POWER, GATE, FRUIT, CELL_CODES,
    STEP_MS, PLAYER_STEP_MS, GHOST_STEP_MS, READY_STEPS, FRUIT_KINDS, FRUIT_STEPS, FRUIT_GAP_MAX, MAX_PLAYERS, SOLO_LIVES, POWER_STEPS, FLASH_STEPS,
    CORNERS: DEFAULT_STAGE.starts, START_FACE: DEFAULT_STAGE.faces, DR, DC,
    DEFAULT_STAGE, parseStage, stageView, boardSize, wrap,
    Match,
  };
});
