// ********************************************************
// TI-King: browser client
// ********************************************************
//
// Draws what the server sends and sends back what the local players press.
// Up to four players can share one browser, in any mix of the four key sets
// and USB controllers (Gamepad API). Everything goes through the server, even
// when all the players sit at the same computer.

"use strict";

(() => {
  const {
    MAZE, ROWS, COLS, WALL, DOT, POWER, GATE, FRUIT, CELL_CODES,
    STEP_MS, PLAYER_STEP_MS, GHOST_STEP_MS, MAX_PLAYERS, SOLO_LIVES, FLASH_STEPS, CORNERS, START_FACE, wrap,
  } = window.TIKing;

  // ---------------------------------------------------------------------------
  // TMS9918A palette and 8x8 patterns
  // ---------------------------------------------------------------------------

  const BLACK = "#000000";
  const LIGHT_GREEN = "#5EDC78";
  const DARK_BLUE = "#5455ED";
  const LIGHT_BLUE = "#7D76FC";
  const MEDIUM_RED = "#FC5554";
  const LIGHT_RED = "#FF7978";
  const CYAN = "#42EBF5";
  const DARK_YELLOW = "#D4C154";
  const LIGHT_YELLOW = "#E6CE80";
  const MAGENTA = "#C95BBA";
  const GRAY = "#CCCCCC";
  const WHITE = "#FFFFFF";

  const PLAYER_COLOURS = [LIGHT_YELLOW, MAGENTA, CYAN, MEDIUM_RED];
  const PLAYER_NAMES = ["YELLOW", "PINK", "BLUE", "RED"];
  // The classic four: red, pink, cyan and orange (dark yellow is the TI's closest orange).
  const GHOST_COLOURS = [LIGHT_RED, MAGENTA, CYAN, DARK_YELLOW];

  const WALL_BITS = [0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF];
  const DOT_BITS = [0x00, 0x00, 0x00, 0x18, 0x18, 0x00, 0x00, 0x00];
  const POWER_BITS = [0x00, 0x3C, 0x7E, 0x7E, 0x7E, 0x7E, 0x3C, 0x00];
  const GATE_BITS = [0x00, 0x00, 0x00, 0xFF, 0xFF, 0x00, 0x00, 0x00];
  // Fruits, by kind (see FRUIT_KINDS): layers of [pattern, colour], drawn
  // in order, as stacked TI sprites would be.
  const FRUITS = [
    [ // Cherries.
      [[0x03, 0x04, 0x0A, 0x11, 0x00, 0x00, 0x00, 0x00], LIGHT_GREEN],
      [[0x00, 0x00, 0x00, 0x00, 0x63, 0xF7, 0xF7, 0x63], MEDIUM_RED],
    ],
    [ // Strawberry.
      [[0x18, 0x7E, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00], LIGHT_GREEN],
      [[0x00, 0x00, 0xFF, 0xB7, 0xFF, 0x6E, 0x3C, 0x18], MEDIUM_RED],
      [[0x00, 0x00, 0x00, 0x48, 0x00, 0x10, 0x00, 0x00], WHITE],
    ],
    [ // Orange.
      [[0x1C, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00], LIGHT_GREEN],
      [[0x00, 0x3C, 0x7E, 0xFF, 0xFF, 0xFF, 0x7E, 0x3C], DARK_YELLOW],
    ],
    [ // Apple.
      [[0x0C, 0x10, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00], LIGHT_GREEN],
      [[0x00, 0x66, 0xFF, 0xFF, 0xFF, 0xFF, 0x7E, 0x24], LIGHT_RED],
      [[0x00, 0x00, 0x40, 0x40, 0x00, 0x00, 0x00, 0x00], WHITE],
    ],
    [ // Grapes.
      [[0x18, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00], LIGHT_GREEN],
      [[0x00, 0x6C, 0xFE, 0xD6, 0x7C, 0x6C, 0x38, 0x10], MAGENTA],
    ],
  ];
  // Player: index 0 closed mouth, 1-4 open mouth facing up/right/down/left.
  const PLAYER_BITS = [
    [0x3C, 0x7E, 0xFF, 0xFF, 0xFF, 0xFF, 0x7E, 0x3C],
    [0x00, 0x62, 0xE3, 0xF7, 0xDF, 0xFF, 0x7E, 0x3C],
    [0x3C, 0x7E, 0xEE, 0xF8, 0xF0, 0xF8, 0x7E, 0x3C],
    [0x3C, 0x7E, 0xFF, 0xDF, 0xF7, 0xE3, 0x62, 0x00],
    [0x3C, 0x7E, 0x77, 0x1F, 0x0F, 0x1F, 0x7E, 0x3C],
  ];
  const GHOST_BITS = [0x3C, 0x7E, 0xDB, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF];
  const SCARED_BITS = [0x3C, 0x7E, 0xFF, 0xDB, 0xFF, 0xA5, 0xDB, 0xFF];

  // The screen in TI pixels: a board that fits every stage (the server says
  // how big), with a one-tile border, two HUD rows and a status row. Each
  // stage is centred on the board.
  const MAZE_TEXT = MAZE.join("");
  const MAX_BOARD = 64;
  const ROOMS_TILES = 3.6; // Width of the room list, in tiles.

  // ---------------------------------------------------------------------------
  // Input: four key sets and up to four controllers
  // ---------------------------------------------------------------------------

  // Directions: 1 up, 2 right, 3 down, 4 left.
  const KEY_SETS = [
    { name: "WASD", keys: { KeyW: 1, KeyD: 2, KeyS: 3, KeyA: 4 } },
    { name: "TFGH", keys: { KeyT: 1, KeyH: 2, KeyG: 3, KeyF: 4 } },
    { name: "IJKL", keys: { KeyI: 1, KeyL: 2, KeyK: 3, KeyJ: 4 } },
    { name: "ARROWS", keys: { ArrowUp: 1, ArrowRight: 2, ArrowDown: 3, ArrowLeft: 4,
      Numpad8: 1, Numpad6: 2, Numpad5: 3, Numpad4: 4 } },
  ];
  const KEY_LOOKUP = {};
  KEY_SETS.forEach((set, i) => {
    for (const [code, d] of Object.entries(set.keys)) KEY_LOOKUP[code] = { dev: "key:" + i, d };
  });

  const PAD_A = 0, PAD_B = 1, PAD_BACK = 8, PAD_START = 9;

  function deviceName(dev) {
    if (!dev) return "";
    const [kind, n] = dev.split(":");
    if (kind === "touch") return "TOUCH";
    return kind === "key" ? KEY_SETS[Number(n)].name : "CONTROLLER " + (Number(n) + 1);
  }

  // ---------------------------------------------------------------------------
  // Sound: effect tables of (divider, ticks) pairs after a priority.
  // Frequency = 111861 / divider; one tick is 8 ms.
  // ---------------------------------------------------------------------------

  const CHOMP1 = [1, 215, 2, 256, 2, 304, 2, 362, 2, 430, 2];
  const CHOMP2 = [1, 430, 2, 362, 2, 304, 2, 256, 2, 215, 2];
  const BUMP = [1, 640, 3, 760, 3];
  const POWER_UP = [2, 285, 6, 214, 6, 170, 6, 143, 6, 107, 10];
  const GHOST_EATEN = [3, 508, 1, 443, 1, 385, 1, 335, 1, 292, 1, 254, 1, 221, 1, 193, 1,
    168, 1, 146, 1, 127, 1, 111, 1, 96, 1, 84, 1, 73, 1, 64, 1, 64, 8];
  const PLAYER_EATEN = [3, 64, 2, 96, 2, 64, 2, 96, 2, 127, 2, 168, 2, 221, 2, 292, 2,
    385, 2, 508, 2, 670, 4, 890, 10];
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
  const CLEAR = [4, 170, 14, 143, 14, 107, 14, 85, 14, 107, 60];
  const FRUIT_EATEN = [3, 254, 3, 214, 3, 170, 3, 127, 3, 107, 6];
  const PELLET_APPEARS = [1, 143, 3, 107, 3, 85, 6];
  const ROUND_WON = [4, 214, 12, 170, 12, 143, 12, 107, 30, 143, 12, 107, 50];
  const KING = [5, 214, 14, 170, 14, 143, 14, 107, 28, 0, 4, 107, 14, 85, 14, 72, 14, 54, 70];
  const GAME_OVER_TUNE = [4, 427, 38, 570, 38, 854, 88];
  const COIN = [2, 113, 10, 85, 36]; // B5 then a long E6, like a coin going in.

  // Tunes, and shared/music.txt, are read by shared/music.js.
  const { TICK_MS, CLOCK, parseScore, toVoices, notesVoice } = window.TIKingMusic;

  // The start tune: TI-King's own until shared/music.txt is loaded.
  const START = {
    priority: 4,
    voices: [
      [notesVoice(`
        G5:2 D5 G5   B5:2 A5 G5   E5:2 G5:2   D5:4
        C5 E5 G5 C6  B5:2 A5:2    F#5 A5 D5 F#5  G5:3 -
      `), 0.13],
      [notesVoice(`
        G3:2 G4:2 G3:2 G4:2  E3:2 E4:2 D3:2 D4:2
        C3:2 C4:2 C3:2 C4:2  D3:2 D4:2 G3:2 -:2
      `), 0.09],
    ],
  };

  function durationMs(effect) {
    if (effect.voices) return Math.max(...effect.voices.map(([table]) => durationMs([0, ...table])));
    let ticks = 0;
    for (let i = 2; i < effect.length; i += 2) ticks += effect[i];
    return ticks * TICK_MS;
  }

  // Two voices like the TMS9919's tone channels: effects and the siren.
  class Sound {
    constructor() {
      this.ctx = null;
      this.buffers = new Map();
      this.fxSource = null;
      this.fxPriority = 0;
      this.fxUntil = 0;
      this.sirenMode = 0;
      this.sirenPlaying = 0;
      this.sirenSource = null;
      this.chompToggle = false;
    }

    // Browsers only allow sound after a key press, a click or a controller button.
    unlock() {
      if (!this.ctx) {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        try {
          this.ctx = new AudioContext();
        } catch (e) {
          return;
        }
        this.sirens = { 1: this.siren(false), 2: this.siren(true) };
      }
      if (this.ctx.state === "suspended") this.ctx.resume();
    }

    render(notes, volume) {
      const rate = this.ctx.sampleRate;
      const perTick = Math.round(rate * TICK_MS / 1000);
      let length = 0;
      for (const [, ticks] of notes) length += perTick * ticks;
      const buffer = this.ctx.createBuffer(1, Math.max(length, 1), rate);
      const data = buffer.getChannelData(0);
      let phase = 0, i = 0;
      for (const [freq, ticks] of notes) {
        for (let n = perTick * ticks; n > 0; n--, i++) {
          if (freq > 0) {
            data[i] = phase < 0.5 ? volume : -volume;
            phase += freq / rate;
            if (phase >= 1) phase -= 1;
          }
        }
      }
      return buffer;
    }

    // Several voices at once, added together like the sound chip's channels.
    mix(voices) {
      const parts = voices.map(([table, volume]) => {
        const notes = [];
        for (let i = 0; i < table.length; i += 2) notes.push([table[i] === 0 ? 0 : CLOCK / table[i], table[i + 1]]);
        return this.render(notes, volume);
      });
      const length = Math.max(...parts.map((b) => b.length));
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const out = buffer.getChannelData(0);
      for (const part of parts) {
        const data = part.getChannelData(0);
        for (let i = 0; i < data.length; i++) out[i] += data[i];
      }
      return buffer;
    }

    siren(fright) {
      const notes = [];
      if (fright) {
        for (let p = 0; p < 8; p++) notes.push([CLOCK / (320 - (p << 4)), 1]);
      } else {
        for (let p = 0; p < 64; p++) {
          let r = (p >> 1) & 31;
          if (r >= 16) r = 31 - r;
          notes.push([CLOCK / (190 - (r << 2)), 1]);
        }
      }
      return this.render(notes, 0.05);
    }

    // Start an effect unless a higher-priority one is still playing.
    play(effect) {
      if (!this.ctx) return;
      const now = performance.now();
      const priority = effect.voices ? effect.priority : effect[0];
      if (now < this.fxUntil && priority < this.fxPriority) return;
      let buffer = this.buffers.get(effect);
      if (!buffer && effect.voices) {
        buffer = this.mix(effect.voices);
        this.buffers.set(effect, buffer);
      }
      if (!buffer) {
        const notes = [];
        for (let i = 1; i < effect.length; i += 2) {
          notes.push([effect[i] === 0 ? 0 : CLOCK / effect[i], effect[i + 1]]);
        }
        buffer = this.render(notes, 0.16);
        this.buffers.set(effect, buffer);
      }
      this.stopEffect();
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.ctx.destination);
      source.start();
      this.fxSource = source;
      this.fxPriority = priority;
      this.fxUntil = now + durationMs(effect);
    }

    stopEffect() {
      if (this.fxSource) {
        try { this.fxSource.stop(); } catch (e) { /* already ended */ }
        this.fxSource = null;
      }
    }

    event(name) {
      switch (name) {
        case "chomp":
          this.chompToggle = !this.chompToggle;
          this.play(this.chompToggle ? CHOMP1 : CHOMP2);
          break;
        case "bump": this.play(BUMP); break;
        case "power": this.play(POWER_UP); break;
        case "ghost": this.play(GHOST_EATEN); break;
        case "eatplayer": this.play(PLAYER_EATEN); break;
        case "death": this.play(DEATH); break;
        case "start": this.play(START); break;
        case "clear": this.play(CLEAR); break;
        case "fruit": this.play(FRUIT_EATEN); break;
        case "pellet": this.play(PELLET_APPEARS); break;
        case "round": this.play(ROUND_WON); break;
        case "king": this.play(KING); break;
        case "gameover": this.play(GAME_OVER_TUNE); break;
        case "coin": this.play(COIN); break;
      }
    }

    // Keep the siren in step with the game; long effects mute it.
    update(mode) {
      if (!this.ctx) return;
      if (performance.now() < this.fxUntil && this.fxPriority >= 4) mode = 0;
      if (mode === this.sirenPlaying) return;
      if (this.sirenSource) {
        this.sirenSource.stop();
        this.sirenSource = null;
      }
      if (mode) {
        const source = this.ctx.createBufferSource();
        source.buffer = this.sirens[mode];
        source.loop = true;
        source.connect(this.ctx.destination);
        source.start();
        this.sirenSource = source;
      }
      this.sirenPlaying = mode;
    }
  }

  // ---------------------------------------------------------------------------
  // Gliding between the tiles the server sends
  // ---------------------------------------------------------------------------

  // Each player and ghost walks, at its own steady speed, the tiles the
  // server sends, one after the other: a snapshot that comes a little early
  // or late does not make it jump or stop. When it falls behind (a burst of
  // snapshots after a slow moment), it walks faster until it has caught up.
  // A step through the edge of the stage slides out one side and in the
  // other; a late turn (see setWant in shared/game.js) goes round the corner.
  // Positions are kept unwrapped while walking: -0.5 is half off the left.
  const CATCH_UP = 0.6;   // Extra speed for each tile behind past the first.
  const MAX_BEHIND = 4;   // Further behind than this, it jumps.

  class Glide {
    constructor() {
      this.tracks = new Map();
    }

    // board: { rows, cols, open(r, c) } of the stage being played.
    set(key, r, c, now, ms, board) {
      let t = this.tracks.get(key);
      if (!t) {
        t = { r, c, from: [r, c], path: [], last: [r, c], ms, time: now, rows: board.rows, cols: board.cols };
        this.tracks.set(key, t);
        return;
      }
      t.ms = ms;
      t.rows = board.rows; t.cols = board.cols;
      const [lr, lc] = t.last;
      const dr = wrapDelta(r - wrap(lr, board.rows), board.rows);
      const dc = wrapDelta(c - wrap(lc, board.cols), board.cols);
      if (dr === 0 && dc === 0) return;
      if (Math.abs(dr) + Math.abs(dc) === 1) {
        this.walk(t, lr + dr, lc + dc);
      } else if (Math.abs(dr) === 1 && Math.abs(dc) === 1) {
        // Round the corner, through whichever tile is open.
        if (board.open(wrap(lr + dr, board.rows), wrap(lc, board.cols))) this.walk(t, lr + dr, lc);
        else this.walk(t, lr, lc + dc);
        this.walk(t, lr + dr, lc + dc);
      } else {
        this.jump(t, r, c);
      }
      if (this.behind(t) > MAX_BEHIND) this.jump(t, r, c);
    }

    jump(t, r, c) {
      t.r = r; t.c = c;
      t.from = [r, c];
      t.path = [];
      t.last = [r, c];
    }

    walk(t, r, c) {
      const path = t.path;
      // Back to the tile before: turn round where it stands instead of
      // walking on and back.
      const before = path.length >= 2 ? path[path.length - 2] : path.length === 1 ? t.from : null;
      if (before && before[0] === r && before[1] === c) {
        if (path.length === 1) { t.from = path[0]; path[0] = [r, c]; }
        else path.pop();
      } else {
        path.push([r, c]);
      }
      t.last = [r, c];
    }

    // Tiles still to walk.
    behind(t) {
      if (!t.path.length) return 0;
      const [r, c] = t.path[0];
      return Math.abs(r - t.r) + Math.abs(c - t.c) + t.path.length - 1;
    }

    // Once a frame: everyone walks on.
    update(now) {
      for (const t of this.tracks.values()) {
        const dt = Math.min(now - t.time, 1000);
        t.time = now;
        let budget = dt / t.ms * (1 + CATCH_UP * Math.max(0, this.behind(t) - 1));
        while (budget > 0 && t.path.length) {
          const [r, c] = t.path[0];
          const dist = Math.abs(r - t.r) + Math.abs(c - t.c);
          if (budget < dist) {
            t.r += Math.sign(r - t.r) * budget;
            t.c += Math.sign(c - t.c) * budget;
            break;
          }
          budget -= dist;
          t.r = r; t.c = c;
          t.from = t.path.shift();
          this.rewrap(t);
        }
      }
    }

    // Through an edge: back inside the stage, the whole track at once.
    rewrap(t) {
      const kr = Math.floor(t.from[0] / t.rows) * t.rows, kc = Math.floor(t.from[1] / t.cols) * t.cols;
      if (!kr && !kc) return;
      const shift = ([r, c]) => [r - kr, c - kc];
      t.r -= kr; t.c -= kc;
      t.from = shift(t.from);
      t.last = shift(t.last);
      t.path = t.path.map(shift);
    }

    // How far into its current tile, 0 to 1; 1 when standing still.
    progress(key) {
      const t = this.tracks.get(key);
      if (!t || !t.path.length) return 1;
      return Math.min(1, Math.abs(t.r - t.from[0]) + Math.abs(t.c - t.from[1]));
    }

    position(key) {
      const t = this.tracks.get(key);
      return t ? [t.c, t.r] : [0, 0];
    }

    clear() {
      this.tracks.clear();
    }
  }

  // The shortest way from one row (or column) to another, through the edges.
  function wrapDelta(d, size) {
    if (d > size / 2) return d - size;
    if (d < -size / 2) return d + size;
    return d;
  }

  // ---------------------------------------------------------------------------
  // The connection to the server
  // ---------------------------------------------------------------------------

  function randomId() {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function storedId() {
    try {
      let id = sessionStorage.getItem("ti-king-id");
      if (!id) {
        id = randomId();
        sessionStorage.setItem("ti-king-id", id);
      }
      return id;
    } catch (e) {
      return randomId();
    }
  }

  // "#new" asks for a new private room instead of matchmaking.
  function wantsNewRoom() {
    return location.hash.toLowerCase() === "#new";
  }

  function hashRoom() {
    const code = location.hash.slice(1).toUpperCase();
    return /^[A-Z]{4}$/.test(code) ? code : "";
  }

  // ---------------------------------------------------------------------------
  // The game screen
  // ---------------------------------------------------------------------------

  class Client {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      // The board is drawn at TI resolution, then scaled up with sharp pixels.
      this.boardRows = ROWS;
      this.boardCols = COLS;
      this.maxCols = COLS; // The widest stage: the screen keeps this width.
      this.setBoard(ROWS, COLS);
      this.patterns = new Map();
      this.sound = new Sound();
      this.glide = new Glide();

      this.loadMusic();
      this.id = storedId();
      this.code = hashRoom();
      this.connected = false;
      this.retries = 0;
      this.room = null;
      this.state = null;
      this.pads = new Map();

      this.statusEl = document.getElementById("status");
      document.getElementById("new").addEventListener("click", () => this.newRoom());
      window.addEventListener("hashchange", () => {
        if (hashRoom() && hashRoom() !== this.code) location.reload();
      });

      this.setupTouch();
      this.resize();
      window.addEventListener("resize", () => this.resize());
      window.addEventListener("keydown", (e) => this.onKey(e));
      canvas.addEventListener("pointerdown", () => this.sound.unlock());
      this.connect();
      requestAnimationFrame((t) => this.frame(t));
    }

    get screenW() {
      return (this.boardCols + 2) * 8;
    }

    // Two HUD rows above the board, two below it, then the status row.
    get screenH() {
      return (this.boardRows + 5) * 8;
    }

    // The start tune from shared/music.txt; the built-in one if it cannot be read.
    loadMusic() {
      fetch("/shared/music.txt", { cache: "no-cache" })
        .then((res) => (res.ok ? res.text() : Promise.reject(new Error("HTTP " + res.status))))
        .then((text) => {
          const score = parseScore(text);
          for (const warning of score.warnings) console.warn("TI-King: shared/music.txt: " + warning);
          START.voices = toVoices(score);
          this.sound.buffers.delete(START);
        })
        .catch((e) => console.warn("TI-King: shared/music.txt not used (" + e.message + ")"));
    }

    setBoard(rows, cols) {
      this.boardRows = rows;
      this.boardCols = cols;
      this.place(ROWS, COLS);
    }

    // Centre a stage of this size on the board.
    place(rows, cols) {
      this.stageRows = rows;
      this.stageCols = cols;
      this.offX = 8 + (this.boardCols - cols) * 4;
      this.offY = 16 + (this.boardRows - rows) * 4;
    }

    // As big as the window allows, in whole screen pixels per TI pixel so
    // that the pixels stay sharp, and never bigger than the window.
    resize() {
      const dpr = window.devicePixelRatio || 1;
      // Room left by the other things on the page: the touch controls sit
      // under the game, or beside it when the body lays out in a row.
      const row = getComputedStyle(document.body).flexDirection === "row";
      let side = 0, below = 8;
      for (const el of document.querySelectorAll("#touch, #arrows, #start, body > #side")) {
        const css = getComputedStyle(el);
        if (css.display === "contents" || css.display === "none" || css.position === "fixed") continue;
        if (el.id === "touch" || el.id === "side" ? row : !row) continue;
        const box = el.getBoundingClientRect();
        if (row) side += box.width + parseFloat(css.marginLeft) + parseFloat(css.marginRight);
        else below += box.height;
      }
      // The room list takes ROOMS_TILES right of the board; as much is kept
      // free on the left so that the game stays in the middle.
      const list = document.body.classList.contains("mobile") ? 0 : 2 * ROOMS_TILES * 8;
      const fit = Math.min((window.innerWidth - side) / (this.screenW + list), (window.innerHeight - below) / this.screenH);
      this.scale = Math.max(1, Math.floor(fit * dpr));
      this.canvas.width = this.screenW * this.scale;
      this.canvas.height = this.screenH * this.scale;
      this.canvas.style.width = (this.canvas.width / dpr) + "px";
      this.canvas.style.height = (this.canvas.height / dpr) + "px";
      // The buttons sit between the two bottom players, under the round number.
      const bar = document.getElementById("bar");
      const tile = 8 * this.scale / dpr;
      bar.style.top = ((this.boardRows + 3.55) * tile) + "px";
      bar.style.fontSize = (0.42 * tile) + "px";
      // Beside the board on a computer; mobile mode styles it in the page.
      const panel = document.getElementById("side");
      const mobile = document.body.classList.contains("mobile");
      panel.style.top = mobile ? "" : (2 * tile) + "px";
      panel.style.fontSize = mobile ? "" : (0.6 * tile) + "px";
      panel.style.paddingLeft = mobile ? "" : (0.5 * tile) + "px";
    }

    // The open rooms and how many play in each, as links: ABCD:2.
    showRooms(list) {
      const ul = document.getElementById("rooms");
      ul.replaceChildren(...list.map((r) => {
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = "#" + r.code;
        a.textContent = r.code + ":" + r.players;
        if (r.code === this.code) a.className = "here";
        li.append(a);
        return li;
      }));
      // Held upright, more rooms can take another line under the game.
      if (document.body.classList.contains("mobile")) this.resize();
    }

    // --- Network ---

    connect() {
      const proto = location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(proto + "//" + location.host + "/ws");
      this.ws = ws;
      ws.onopen = () => {
        this.retries = 0;
        this.send({ t: "hello", id: this.id, room: this.code, new: !this.code && wantsNewRoom() });
      };
      ws.onmessage = (e) => {
        let msg;
        try {
          msg = JSON.parse(e.data);
        } catch (err) {
          return;
        }
        this.onMessage(msg);
      };
      ws.onclose = () => {
        this.connected = false;
        this.showStatus();
        const wait = Math.min(5000, 500 * 2 ** this.retries++);
        setTimeout(() => this.connect(), wait);
      };
    }

    send(obj) {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj));
    }

    onMessage(msg) {
      if (msg.t === "welcome") {
        this.connected = true;
        this.code = msg.room;
        this.copyLink();
        if (msg.id !== this.id) {
          this.id = msg.id;
          try { sessionStorage.setItem("ti-king-id", msg.id); } catch (e) { /* no storage */ }
        }
        history.replaceState(null, "", "#" + this.code);
        const board = msg.board;
        if (board && Number.isInteger(board.rows) && Number.isInteger(board.cols) &&
            board.rows >= ROWS && board.cols >= COLS && board.rows <= MAX_BOARD && board.cols <= MAX_BOARD &&
            (board.rows !== this.boardRows || board.cols !== this.boardCols)) {
          this.maxCols = board.cols;
          this.setBoard(this.boardRows, board.cols);
          this.resize();
        }
        this.showStatus();
      } else if (msg.t === "room") {
        const old = this.room;
        const wasPlaying = old && old.playing;
        // A coin drops when a player joins: a slot newly taken by a person
        // (not the computer), or one of this browser's players queued. A
        // person's slot freed plays the death tune.
        if (old && old.code === msg.code) {
          const person = (s) => s.taken && !s.cpu;
          const joined = msg.slots.some((s, i) => person(s) && !person(old.slots[i])) ||
            (msg.queued || []).some((dev) => !(old.queued || []).includes(dev));
          const left = msg.slots.some((s, i) => !s.taken && person(old.slots[i]));
          if (joined) this.sound.event("coin");
          else if (left) this.sound.event("death");
        }
        this.room = msg;
        if (!msg.playing) {
          this.state = null;
          if (wasPlaying) this.glide.clear();
        }
        this.showStatus();
      } else if (msg.t === "state") {
        this.onState(msg);
      } else if (msg.t === "rooms") {
        this.showRooms(msg.list);
      }
    }

    onState(s) {
      const now = performance.now();
      if (!this.state || s.round !== this.state.round || s.stage !== this.state.stage) this.glide.clear();
      // Big players move every step, small ones a little slower (see shared/game.js).
      const board = {
        rows: s.rows, cols: s.cols,
        open: (r, c) => { const ch = s.maze[r * s.cols + c]; return ch !== "#" && ch !== "-"; },
      };
      for (const p of s.players) this.glide.set("p" + p.slot, p.r, p.c, now, p.power > 0 ? STEP_MS : PLAYER_STEP_MS, board);
      s.ghosts.forEach((g, i) => this.glide.set("g" + i, g.r, g.c, now, g.scared ? 2 * STEP_MS : GHOST_STEP_MS, board));
      this.state = s;
      for (const name of s.events) this.sound.event(name);
    }

    showStatus() {
      let text = "";
      if (this.connected && this.room) {
        const mine = this.mySlots().length;
        if (this.room.playing) text = mine ? "" : this.queued().length ? "Joining next round" : "Watching";
      }
      this.statusEl.textContent = text;
      this.statusEl.classList.toggle("offline", !this.connected);
      document.body.classList.toggle("offline", !this.connected);
    }

    // Entering a room copies its link, ready to send to friends. Browsers
    // may refuse until the page is used, so it tries again at the first
    // key press or click.
    copyLink() {
      const link = location.origin + location.pathname + "#" + this.code;
      if (this.copied === link || !navigator.clipboard) return;
      navigator.clipboard.writeText(link).then(() => { this.copied = link; }, () => {
        const retry = () => {
          removeEventListener("keydown", retry, true);
          removeEventListener("pointerdown", retry, true);
          this.copyLink();
        };
        addEventListener("keydown", retry, true);
        addEventListener("pointerdown", retry, true);
      });
    }

    newRoom() {
      try { sessionStorage.removeItem("ti-king-id"); } catch (e) { /* no storage */ }
      location.hash = "new";
      location.reload();
    }

    queued() {
      return this.room && this.room.queued ? this.room.queued : [];
    }

    // --- Slots and devices ---

    mySlots() {
      if (!this.room) return [];
      const out = [];
      this.room.slots.forEach((s, i) => { if (s.mine) out.push(i); });
      return out;
    }

    slotOf(dev) {
      if (!this.room) return -1;
      return this.room.slots.findIndex((s) => s.mine && s.dev === dev);
    }

    // A direction from a key set or a controller: steer its player, or join
    // (during somebody else's game, that queues for the next one).
    deviceDirection(dev, d) {
      if (!this.room) return;
      const slot = this.slotOf(dev);
      if (slot >= 0) {
        if (this.room.playing) this.send({ t: "dir", slot, d });
      } else if (!this.queued().includes(dev)) {
        this.send({ t: "join", dev });
      }
    }

    onKey(e) {
      this.sound.unlock();
      const hit = KEY_LOOKUP[e.code];
      if (hit) {
        e.preventDefault();
        if (!e.repeat) this.deviceDirection(hit.dev, hit.d);
        return;
      }
      if (e.target instanceof HTMLButtonElement) return;
      if (e.code === "Enter" || e.code === "NumpadEnter" || e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) this.send({ t: "start" });
      } else if (e.code === "Escape" || e.code === "Backspace") {
        e.preventDefault();
        this.escape();
      }
    }

    // Esc: a player in a game stops it for everyone (back to the title
    // screen, wins kept); otherwise it leaves the slots or the queue.
    escape() {
      if (this.room && this.room.playing && this.room.slots.some((s) => s.mine)) this.send({ t: "quit" });
      else this.send({ t: "leave" });
    }

    // Mobile mode, on touch screens (or forced with ?mobile=1, off with
    // ?mobile=0): on-screen arrows steer one player, the "touch" device,
    // and START joins and starts. A finger can slide from arrow to arrow.
    setupTouch() {
      const forced = new URLSearchParams(location.search).get("mobile");
      const on = forced ? forced === "1" : matchMedia("(pointer: coarse)").matches;
      document.body.classList.toggle("mobile", on);
      if (!on) return;
      // The room list and NEW go in the page, before the controls.
      document.body.insertBefore(document.getElementById("side"), document.getElementById("touch"));
      const dev = "touch:0";
      const arrows = document.getElementById("arrows");
      const start = document.getElementById("start");
      let held = 0;
      const show = (d) => {
        for (const el of arrows.children) el.classList.toggle("on", Number(el.dataset.d) === d);
      };
      // The direction is the side of the cross the finger is on.
      const aim = (e) => {
        const box = arrows.getBoundingClientRect();
        const x = e.clientX - box.left - box.width / 2, y = e.clientY - box.top - box.height / 2;
        if (Math.max(Math.abs(x), Math.abs(y)) < box.width / 10) return;
        const d = Math.abs(x) > Math.abs(y) ? (x > 0 ? 2 : 4) : (y > 0 ? 3 : 1);
        if (d === held) return;
        held = d;
        show(d);
        this.deviceDirection(dev, d);
      };
      arrows.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        this.sound.unlock();
        arrows.setPointerCapture(e.pointerId);
        held = 0;
        aim(e);
      });
      arrows.addEventListener("pointermove", (e) => { if (arrows.hasPointerCapture(e.pointerId)) aim(e); });
      const release = () => { held = 0; show(0); };
      arrows.addEventListener("pointerup", release);
      arrows.addEventListener("pointercancel", release);

      start.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        this.sound.unlock();
        start.classList.add("on");
        if (!this.room) return;
        if (this.slotOf(dev) < 0) this.send({ t: "join", dev });
        if (!this.room.playing) this.send({ t: "start" });
      });
      for (const type of ["pointerup", "pointercancel", "pointerleave"]) {
        start.addEventListener(type, () => start.classList.remove("on"));
      }
      // No zooming or page menus from taps that miss a button.
      document.addEventListener("contextmenu", (e) => e.preventDefault());
      document.addEventListener("dblclick", (e) => e.preventDefault());
    }

    // Controllers: D-pad or left stick steer, A joins, B leaves, Start starts.
    readPads() {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      for (const pad of pads) {
        if (!pad || !pad.connected) continue;
        const dev = "pad:" + pad.index;
        const prev = this.pads.get(pad.index) || { dir: 0, a: false, b: false, start: false };
        const pressed = (i) => Boolean(pad.buttons[i] && pad.buttons[i].pressed);

        let x = 0, y = 0;
        if (pressed(12)) y = -1;
        else if (pressed(13)) y = 1;
        if (pressed(14)) x = -1;
        else if (pressed(15)) x = 1;
        if (!x && !y && pad.axes.length >= 2) {
          const ax = pad.axes[0], ay = pad.axes[1];
          x = ax < -0.5 ? -1 : ax > 0.5 ? 1 : 0;
          y = ay < -0.5 ? -1 : ay > 0.5 ? 1 : 0;
        }
        let dir = prev.dir;
        if (!x && !y) dir = 0;
        else if (!(x && y)) dir = y < 0 ? 1 : x > 0 ? 2 : y > 0 ? 3 : 4; // Diagonals keep the last one.
        if (dir && dir !== prev.dir) {
          this.sound.unlock();
          this.deviceDirection(dev, dir);
        }

        const a = pressed(PAD_A), b = pressed(PAD_B), back = pressed(PAD_BACK), start = pressed(PAD_START);
        if (back && !prev.back) this.escape();
        if (a && !prev.a) {
          this.sound.unlock();
          if (this.slotOf(dev) < 0) this.send({ t: "join", dev });
        }
        if (b && !prev.b) {
          const slot = this.slotOf(dev);
          if (slot >= 0) this.send({ t: "leave", slot });
        }
        if (start && !prev.start) {
          this.sound.unlock();
          this.send({ t: "start" });
        }
        this.pads.set(pad.index, { dir, a, b, back, start });
      }
    }

    // --- Main loop ---

    frame(now) {
      this.readPads();
      // Shown once the room is known, and during a game once its first state is.
      const ready = Boolean(this.room && (!this.room.playing || this.state));
      if (ready && document.body.classList.contains("loading")) {
        this.draw(now);
        document.body.classList.remove("loading");
      }
      const s = this.state;
      let siren = 0;
      if (s && s.phase === "playing") siren = s.power > 0 ? 2 : 1;
      this.sound.update(siren);
      this.draw(now);
      requestAnimationFrame((t) => this.frame(t));
    }

    // --- Drawing ---

    pattern(rows, colour) {
      const key = rows.join(",") + colour;
      let image = this.patterns.get(key);
      if (!image) {
        image = document.createElement("canvas");
        image.width = 8;
        image.height = 8;
        const g = image.getContext("2d");
        g.fillStyle = colour;
        rows.forEach((bits, y) => {
          for (let x = 0; x < 8; x++) if (bits & (0x80 >> x)) g.fillRect(x, y, 1, 1);
        });
        this.patterns.set(key, image);
      }
      return image;
    }

    // An 8x8 pattern at a board tile; magnified ones are 16x16 like TI sprites.
    blit(rows, colour, col, row, magnified) {
      const x = Math.round(this.offX + col * 8), y = Math.round(this.offY + row * 8);
      if (magnified) this.ctx.drawImage(this.pattern(rows, colour), x - 4, y - 4, 16, 16);
      else this.ctx.drawImage(this.pattern(rows, colour), x, y);
    }

    // Half through an edge of the stage, drawn on both sides, each cut at the edge.
    blitWrapped(rows, colour, col, row, magnified) {
      const cols = this.stageCols, nrows = this.stageRows;
      const outC = col < 0 ? cols : col > cols - 1 ? -cols : 0;
      const outR = row < 0 ? nrows : row > nrows - 1 ? -nrows : 0;
      if (!outC && !outR) return this.blit(rows, colour, col, row, magnified);
      this.blitInside(rows, colour, col, row, magnified);
      this.blitInside(rows, colour, col + outC, row + outR, magnified);
    }

    // The part of a pattern that falls inside the stage. It copies only that
    // part, with no clip(): some browsers' accelerated canvases mishandle one.
    blitInside(rows, colour, col, row, magnified) {
      const size = magnified ? 16 : 8;
      const x = Math.round(this.offX + col * 8) - (magnified ? 4 : 0);
      const y = Math.round(this.offY + row * 8) - (magnified ? 4 : 0);
      const x0 = Math.max(x, this.offX), y0 = Math.max(y, this.offY);
      const x1 = Math.min(x + size, this.offX + this.stageCols * 8);
      const y1 = Math.min(y + size, this.offY + this.stageRows * 8);
      if (x1 <= x0 || y1 <= y0) return;
      const k = 8 / size;
      this.ctx.drawImage(this.pattern(rows, colour),
        (x0 - x) * k, (y0 - y) * k, (x1 - x0) * k, (y1 - y0) * k, x0, y0, x1 - x0, y1 - y0);
    }

    draw(now) {
      // A game has started but its first state is not here yet: keep the
      // last picture rather than draw the wrong stage for a moment.
      if (this.room && this.room.playing && !this.state) return;
      // The screen is as tall as the stage on show, and as wide as the widest.
      const shown = this.room && this.room.playing ? this.state : this.room && this.room.stage;
      const shownRows = shown && Number.isInteger(shown.rows) && shown.rows >= 3 && shown.rows <= MAX_BOARD ? shown.rows : this.boardRows;
      if (shownRows !== this.boardRows || this.maxCols !== this.boardCols) {
        this.setBoard(shownRows, this.maxCols);
        this.resize();
      }
      // The maze and everyone in it are drawn straight on the screen, in TI
      // pixels (scaled up by this.scale), not on a small canvas copied up
      // afterwards: Firefox, with some graphics cards, shows that copy
      // blank or striped.
      const g = this.ctx;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.imageSmoothingEnabled = false;
      g.fillStyle = BLACK;
      g.fillRect(0, 0, this.canvas.width, this.canvas.height);
      g.setTransform(this.scale, 0, 0, this.scale, 0, 0);

      const s = this.room && this.room.playing ? this.state : null;
      // On the title screen, the stage the next game starts on.
      const next = !s && this.room && this.room.stage;
      const cells = s ? s.maze : next ? next.maze : MAZE_TEXT;
      const rows = s ? s.rows : next ? next.rows : ROWS, cols = s ? s.cols : next ? next.cols : COLS;
      this.place(rows, cols);
      const phase = s ? s.phase : "lobby";
      const blink = Math.floor(now / 200) & 1;

      // Walls flash white for the winner of a round.
      const wallColour = phase === "round" && s.winner >= 0 && Math.floor(now / 250) & 1 ? WHITE : LIGHT_BLUE;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const cell = CELL_CODES[cells[r * cols + c]];
          if (cell === WALL) this.blit(WALL_BITS, wallColour, c, r);
          else if (cell === DOT) this.blit(DOT_BITS, WHITE, c, r);
          else if (cell === POWER) {
            if (!(phase === "playing" && blink)) this.blit(POWER_BITS, WHITE, c, r);
          } else if (cell === GATE) this.blit(GATE_BITS, WHITE, c, r);
          else if (cell === FRUIT) {
            const f = s && s.fruit && s.fruit.r === r && s.fruit.c === c ? s.fruit : null;
            const kind = f && FRUITS[f.kind] ? f.kind : 0;
            for (const [bits, colour] of FRUITS[kind]) this.blit(bits, colour, c, r);
          }
        }
      }

      if (s) this.drawActors(s, now);
      else if (this.room) this.drawLobbyPlayers();

      // The HUD and the banners are drawn in screen pixels.
      g.setTransform(1, 0, 0, 1, 0, 0);
      this.drawHud(s);
      if (s) this.drawGameText(s);
    }

    drawActors(s, now) {
      this.glide.update(now);
      if (s.phase !== "over") {
        s.ghosts.forEach((gh, i) => {
          const [x, y] = this.glide.position("g" + i);
          if (gh.scared) {
            const flash = s.power <= FLASH_STEPS && s.power % 2 === 0;
            this.blitWrapped(SCARED_BITS, flash ? WHITE : DARK_BLUE, x, y);
          } else {
            this.blitWrapped(GHOST_BITS, GHOST_COLOURS[i], x, y);
          }
        });
      }
      // Powered players are drawn last, on top.
      const order = [...s.players].sort((a, b) => (a.power > 0) - (b.power > 0));
      for (const p of order) {
        const key = "p" + p.slot;
        const [x, y] = this.glide.position(key);
        const colour = PLAYER_COLOURS[p.slot];
        if (!p.alive) {
          // Eaten players blink for a moment where they fell.
          if (!p.gone && p.died < 12 && Math.floor(now / 100) & 1) this.blitWrapped(PLAYER_BITS[0], colour, x, y);
          continue;
        }
        let frame = p.face;
        const t = this.glide.progress(key);
        if (s.phase === "dying" || (s.phase === "playing" && t >= 0.5 && t < 1)) frame = 0;
        // While someone is big, the small players turn blue like the ghosts.
        const powered = p.power > 0;
        const flash = s.power > 0 && s.power <= FLASH_STEPS && s.power % 2 === 0;
        const body = s.power > 0 ? (flash ? WHITE : powered ? colour : DARK_BLUE) : colour;
        this.blitWrapped(PLAYER_BITS[frame], body, x, y, powered && !flash);
      }
    }

    drawLobbyPlayers() {
      const starts = this.room.stage ? this.room.stage.starts : CORNERS;
      const faces = this.room.stage ? this.room.stage.faces : START_FACE;
      this.room.slots.forEach((slot, i) => {
        if (!slot.taken) return;
        const [r, c] = starts[i];
        this.blit(PLAYER_BITS[faces[i]], PLAYER_COLOURS[i], c, r);
      });
    }

    font(size) {
      return "bold " + Math.round(size) + "px Consolas, 'Courier New', monospace";
    }

    // Text at a screen position in tiles; align is left, center or right.
    text(str, colour, col, row, size = 0.7, align = "left", box = false) {
      const g = this.ctx;
      const t = 8 * this.scale;
      g.font = this.font(t * size);
      g.textAlign = align;
      g.textBaseline = "middle";
      const x = col * t, y = row * t + t / 2;
      if (box) {
        const width = g.measureText(str).width;
        const left = align === "center" ? x - width / 2 : align === "right" ? x - width : x;
        g.fillStyle = BLACK;
        g.fillRect(left - t / 2, y - t * size * 0.75, width + t, t * size * 1.5);
      }
      g.fillStyle = colour;
      g.fillText(str, x, y);
    }

    // A line of text across the middle of the stage. row is a row of
    // TI-King's own maze, scaled to the stage on show.
    banner(str, colour, row, size = 0.95) {
      const at = this.offY / 8 + row * this.stageRows / ROWS;
      this.text(str, colour, (this.boardCols + 2) / 2, at, size, "center", true);
    }

    // A player's icon, in its colour, at a HUD tile.
    hudIcon(colour, col, row) {
      const t = 8 * this.scale;
      this.ctx.drawImage(this.pattern(PLAYER_BITS[2], colour), Math.round(col * t), Math.round(row * t), t, t);
    }

    // Each player's HUD sits in the corner it starts from: P1 bottom left,
    // P2 bottom right, P3 top right, P4 top left, always the same two lines:
    //   (icon) WASD
    //   0 WIN
    // On the right-hand side, mirrored.
    hudCorner(slot) {
      const right = slot === 1 || slot === 2;
      const row = slot <= 1 ? this.boardRows + 2 : 0;
      return { right, row, edge: right ? this.boardCols + 1 : 1 };
    }

    drawHud(s) {
      const winsText = (n) => n + (n <= 1 ? " WIN" : " WINS");
      for (let slot = 0; slot < MAX_PLAYERS; slot++) {
        const { right, row, edge } = this.hudCorner(slot);
        const align = right ? "right" : "left";
        const info = this.room ? this.room.slots[slot] : { taken: false };
        const p = s ? s.players.find((q) => q.slot === slot) : null;
        // Who plays it: this browser's device, REMOTE, AWAY or CPU; a free
        // slot shows its key set, in grey.
        let name = KEY_SETS[slot].name, here = false;
        if (p && p.cpu) { name = "CPU"; here = true; }
        else if (p && p.gone) name = "LEFT";
        else if (info.taken) {
          here = true;
          name = info.cpu ? "CPU" : info.mine ? deviceName(info.dev) : info.online ? "REMOTE" : "AWAY";
        }
        const wins = p ? p.wins : info.wins || 0;
        const colour = here ? PLAYER_COLOURS[slot] : GRAY;
        this.hudIcon(colour, right ? edge - 1 : edge, row);
        this.text(name, colour, right ? edge - 1.25 : edge + 1.25, row, 0.7, align);
        this.text(winsText(wins), here ? WHITE : GRAY, edge, row + 1, 0.7, align);
      }
      const middle = (this.boardCols + 2) / 2;

      // Status row under the bottom players.
      const row = this.boardRows + 4;
      if (s && s.solo) {
        const p = s.players[0];
        for (let i = 0; i < Math.min(p.lives - (s.phase === "dying" ? 0 : 1), SOLO_LIVES); i++) {
          const icon = this.pattern(PLAYER_BITS[4], PLAYER_COLOURS[p.slot]);
          this.ctx.drawImage(icon, (this.boardCols - i * 2) * 8 * this.scale, row * 8 * this.scale,
            8 * this.scale, 8 * this.scale);
        }
      } else if (s) {
        // In the middle, right over the buttons.
        this.text("ROUND " + s.round, GRAY, middle, this.boardRows + 1.9, 0.65, "center");
      }
      if (s && !this.mySlots().some((slot) => s.players.some((p) => p.slot === slot))) {
        const waiting = this.queued().length;
        this.text(waiting ? (s.solo ? "YOU PLAY NEXT GAME" : "YOU PLAY NEXT ROUND") : "WATCHING - PRESS A KEY TO PLAY NEXT",
          LIGHT_GREEN, (this.boardCols + 2) / 2, row, 0.6, "center");
      }
    }

    drawGameText(s) {
      const name = (slot) => PLAYER_NAMES[slot];
      if (s.phase === "ready") {
        if (!s.solo) this.banner("ROUND " + s.round, WHITE, 6);
        this.banner("READY", LIGHT_YELLOW, 14);
      } else if (s.phase === "round") {
        if (s.winner >= 0) this.drawWinner(s);
        else this.banner("NO WINNER", WHITE, 12, 1.4);
      } else if ((s.phase === "over" || s.phase === "end") && s.solo) {
        this.banner("GAME OVER", MEDIUM_RED, 6);
      }
    }

    // The round's winner: the icon, big, then WINNER and the rounds won so far.
    drawWinner(s) {
      const winner = s.players.find((p) => p.slot === s.winner);
      const wins = winner ? winner.wins : 0;
      const t = 8 * this.scale;
      const size = 4 * t;
      const x = Math.round(((this.boardCols + 2) / 2) * t - size / 2);
      const y = Math.round((this.offY / 8 + 7 * this.stageRows / ROWS) * t - size / 2);
      const g = this.ctx;
      g.fillStyle = BLACK;
      g.fillRect(x - t, y - t, size + 2 * t, size + 2 * t);
      g.imageSmoothingEnabled = false;
      g.drawImage(this.pattern(PLAYER_BITS[2], PLAYER_COLOURS[s.winner]), x, y, size, size);
      this.banner("WINNER", PLAYER_COLOURS[s.winner], 12, 1.4);
      this.banner(wins + (wins <= 1 ? " WIN" : " WINS"), WHITE, 14.5, 1.1);
    }
  }

  window.tiKing = new Client(document.getElementById("screen"));
})();
