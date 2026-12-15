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
    STEP_MS, GHOST_STEP_MS, MAX_PLAYERS, SOLO_LIVES, FLASH_STEPS, CORNERS, START_FACE,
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
  const FRUIT_BITS = [0x03, 0x04, 0x0A, 0x11, 0x63, 0xF7, 0xF7, 0x63]; // Cherries.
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

  const PAD_A = 0, PAD_B = 1, PAD_START = 9;

  function deviceName(dev) {
    if (!dev) return "";
    const [kind, n] = dev.split(":");
    return kind === "key" ? KEY_SETS[Number(n)].name : "PAD " + (Number(n) + 1);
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
  const START = [4, 214, 18, 170, 18, 143, 18, 107, 36, 0, 4, 143, 18, 127, 18, 113, 18, 107, 54];
  const CLEAR = [4, 170, 14, 143, 14, 107, 14, 85, 14, 107, 60];
  const FRUIT_EATEN = [3, 254, 3, 214, 3, 170, 3, 127, 3, 107, 6];
  const PELLET_APPEARS = [1, 143, 3, 107, 3, 85, 6];
  const ROUND_WON = [4, 214, 12, 170, 12, 143, 12, 107, 30, 143, 12, 107, 50];
  const KING = [5, 214, 14, 170, 14, 143, 14, 107, 28, 0, 4, 107, 14, 85, 14, 72, 14, 54, 70];
  const GAME_OVER_TUNE = [4, 427, 38, 570, 38, 854, 88];

  const TICK_MS = 8;
  const CLOCK = 111861;

  function durationMs(effect) {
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
      if (now < this.fxUntil && effect[0] < this.fxPriority) return;
      let buffer = this.buffers.get(effect);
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
      this.fxPriority = effect[0];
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

  class Glide {
    constructor() {
      this.tracks = new Map();
    }

    set(key, r, c, now, ms) {
      const t = this.tracks.get(key);
      if (!t) {
        this.tracks.set(key, { fromR: r, fromC: c, r, c, start: 0, ms });
        return;
      }
      if (t.r === r && t.c === c) return;
      // A jump of more than one tile (the tunnel, a respawn) does not glide.
      const far = Math.abs(t.r - r) + Math.abs(t.c - c) > 1;
      t.fromR = far ? r : t.r;
      t.fromC = far ? c : t.c;
      t.r = r; t.c = c;
      t.start = now; t.ms = ms;
    }

    progress(key, now) {
      const t = this.tracks.get(key);
      if (!t) return 1;
      const p = (now - t.start) / t.ms;
      return p < 0 ? 0 : p > 1 ? 1 : p;
    }

    position(key, now) {
      const t = this.tracks.get(key);
      const p = this.progress(key, now);
      return [t.fromC + (t.c - t.fromC) * p, t.fromR + (t.r - t.fromR) * p];
    }

    clear() {
      this.tracks.clear();
    }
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
      this.board = document.createElement("canvas");
      this.boardRows = ROWS;
      this.boardCols = COLS;
      this.setBoard(ROWS, COLS);
      this.patterns = new Map();
      this.sound = new Sound();
      this.glide = new Glide();

      this.id = storedId();
      this.code = hashRoom();
      this.connected = false;
      this.retries = 0;
      this.room = null;
      this.state = null;
      this.pads = new Map();

      this.statusEl = document.getElementById("status");
      document.getElementById("copy").addEventListener("click", () => this.copyLink());
      document.getElementById("new").addEventListener("click", () => this.newRoom());
      window.addEventListener("hashchange", () => {
        if (hashRoom() && hashRoom() !== this.code) location.reload();
      });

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

    get screenH() {
      return (this.boardRows + 3) * 8;
    }

    setBoard(rows, cols) {
      this.boardRows = rows;
      this.boardCols = cols;
      this.board.width = this.screenW;
      this.board.height = this.screenH;
      this.boardCtx = this.board.getContext("2d");
      this.place(ROWS, COLS);
    }

    // Centre a stage of this size on the board.
    place(rows, cols) {
      this.stageRows = rows;
      this.stageCols = cols;
      this.offX = 8 + (this.boardCols - cols) * 4;
      this.offY = 16 + (this.boardRows - rows) * 4;
    }

    // Whole-number scaling, up to 4 screen pixels per TI pixel.
    resize() {
      const dpr = window.devicePixelRatio || 1;
      const fit = Math.min(window.innerWidth / this.screenW, (window.innerHeight - 64) / this.screenH);
      const cssScale = Math.max(1, Math.min(4, Math.floor(fit)));
      this.scale = Math.max(1, Math.round(cssScale * dpr));
      this.canvas.width = this.screenW * this.scale;
      this.canvas.height = this.screenH * this.scale;
      this.canvas.style.width = (this.canvas.width / dpr) + "px";
      this.canvas.style.height = (this.canvas.height / dpr) + "px";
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
        if (msg.id !== this.id) {
          this.id = msg.id;
          try { sessionStorage.setItem("ti-king-id", msg.id); } catch (e) { /* no storage */ }
        }
        history.replaceState(null, "", "#" + this.code);
        const board = msg.board;
        if (board && Number.isInteger(board.rows) && Number.isInteger(board.cols) &&
            board.rows >= ROWS && board.cols >= COLS && board.rows <= MAX_BOARD && board.cols <= MAX_BOARD &&
            (board.rows !== this.boardRows || board.cols !== this.boardCols)) {
          this.setBoard(board.rows, board.cols);
          this.resize();
        }
        this.showStatus();
      } else if (msg.t === "room") {
        const wasPlaying = this.room && this.room.playing;
        this.room = msg;
        if (!msg.playing) {
          this.state = null;
          if (wasPlaying) this.glide.clear();
        }
        this.showStatus();
      } else if (msg.t === "state") {
        this.onState(msg);
      }
    }

    onState(s) {
      const now = performance.now();
      if (!this.state || s.round !== this.state.round || s.stage !== this.state.stage) this.glide.clear();
      for (const p of s.players) this.glide.set("p" + p.slot, p.r, p.c, now, STEP_MS);
      s.ghosts.forEach((g, i) => this.glide.set("g" + i, g.r, g.c, now, g.scared ? 2 * STEP_MS : GHOST_STEP_MS));
      this.state = s;
      for (const name of s.events) this.sound.event(name);
    }

    showStatus() {
      let text = "Connecting";
      if (this.connected && this.room) {
        const mine = this.mySlots().length;
        if (this.room.playing) text = mine ? "Playing" : this.queued().length ? "Joining next round" : "Watching";
        else text = mine ? "In lobby" : "Join with a key or controller";
      }
      this.statusEl.textContent = text;
      this.statusEl.classList.toggle("offline", !this.connected);
    }

    copyLink() {
      const link = location.origin + location.pathname + "#" + this.code;
      if (navigator.clipboard) navigator.clipboard.writeText(link).catch(() => {});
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
        this.send({ t: "leave" });
      }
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

        const a = pressed(PAD_A), b = pressed(PAD_B), start = pressed(PAD_START);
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
        this.pads.set(pad.index, { dir, a, b, start });
      }
    }

    // --- Main loop ---

    frame(now) {
      this.readPads();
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
      if (magnified) this.boardCtx.drawImage(this.pattern(rows, colour), x - 4, y - 4, 16, 16);
      else this.boardCtx.drawImage(this.pattern(rows, colour), x, y);
    }

    draw(now) {
      const b = this.boardCtx;
      b.imageSmoothingEnabled = false;
      b.fillStyle = BLACK;
      b.fillRect(0, 0, this.screenW, this.screenH);

      const s = this.room && this.room.playing ? this.state : null;
      const cells = s ? s.maze : MAZE_TEXT;
      const rows = s ? s.rows : ROWS, cols = s ? s.cols : COLS;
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
          else if (cell === FRUIT) this.blit(FRUIT_BITS, MEDIUM_RED, c, r);
        }
      }

      if (s) this.drawActors(s, now);
      else if (this.room) this.drawLobbyPlayers();

      const g = this.ctx;
      g.imageSmoothingEnabled = false;
      g.drawImage(this.board, 0, 0, this.canvas.width, this.canvas.height);
      this.drawHud(s);
      if (s) this.drawGameText(s);
      else this.drawLobbyText();
    }

    drawActors(s, now) {
      if (s.phase !== "over") {
        s.ghosts.forEach((gh, i) => {
          const [x, y] = this.glide.position("g" + i, now);
          if (gh.scared) {
            const flash = s.power <= FLASH_STEPS && s.power % 2 === 0;
            this.blit(SCARED_BITS, flash ? WHITE : DARK_BLUE, x, y);
          } else {
            this.blit(GHOST_BITS, GHOST_COLOURS[i], x, y);
          }
        });
      }
      // Powered players are drawn last, on top.
      const order = [...s.players].sort((a, b) => (a.power > 0) - (b.power > 0));
      for (const p of order) {
        const key = "p" + p.slot;
        const [x, y] = this.glide.position(key, now);
        const colour = PLAYER_COLOURS[p.slot];
        if (!p.alive) {
          // Eaten players blink for a moment where they fell.
          if (!p.gone && p.died < 10 && Math.floor(now / 100) & 1) this.blit(PLAYER_BITS[0], colour, x, y);
          continue;
        }
        let frame = p.face;
        const t = this.glide.progress(key, now);
        if (s.phase === "dying" || (s.phase === "playing" && t >= 0.5 && t < 1)) frame = 0;
        const powered = p.power > 0;
        const flash = powered && p.power <= FLASH_STEPS && p.power % 2 === 0;
        this.blit(PLAYER_BITS[frame], flash ? WHITE : colour, x, y, powered && !flash);
      }
    }

    drawLobbyPlayers() {
      this.room.slots.forEach((slot, i) => {
        if (!slot.taken) return;
        const [r, c] = CORNERS[i];
        this.blit(PLAYER_BITS[START_FACE[i]], PLAYER_COLOURS[i], c, r);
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

    drawHud(s) {
      const width = (this.boardCols + 2) / MAX_PLAYERS;
      for (let slot = 0; slot < MAX_PLAYERS; slot++) {
        const x = 1 + slot * width;
        const colour = PLAYER_COLOURS[slot];
        const label = "P" + (slot + 1);
        if (s) {
          const p = s.players.find((q) => q.slot === slot);
          if (!p) {
            this.text(label, GRAY, x, 0);
            continue;
          }
          const wins = s.solo ? "" : " " + p.wins + (p.wins === 1 ? " WIN" : " WINS");
          this.text((p.cpu ? "CPU" : label) + wins, colour, x, 0);
          this.text(p.gone ? "LEFT" : String(p.score).padStart(5, "0"), p.gone ? GRAY : WHITE, x, 1);
        } else if (this.room) {
          const slotInfo = this.room.slots[slot];
          this.text(label, slotInfo.taken ? colour : GRAY, x, 0);
          let status = "OPEN";
          if (slotInfo.taken) {
            status = slotInfo.cpu ? "CPU" : slotInfo.mine ? deviceName(slotInfo.dev) : slotInfo.online ? "REMOTE" : "AWAY";
          }
          this.text(status, slotInfo.taken ? WHITE : GRAY, x, 1);
        }
      }

      // Status row under the board.
      const row = this.boardRows + 2;
      this.text("ROOM: " + (this.code || "----"), GRAY, 1, row);
      if (s && s.solo) {
        const p = s.players[0];
        for (let i = 0; i < Math.min(p.lives - (s.phase === "dying" ? 0 : 1), SOLO_LIVES); i++) {
          const icon = this.pattern(PLAYER_BITS[4], PLAYER_COLOURS[p.slot]);
          this.ctx.drawImage(icon, (this.boardCols - i * 2) * 8 * this.scale, row * 8 * this.scale,
            8 * this.scale, 8 * this.scale);
        }
      } else if (s) {
        this.text("ROUND " + s.round, GRAY, this.boardCols + 1, row, 0.7, "right");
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
        this.banner("SCORE " + s.players[0].score, WHITE, 14);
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
      this.banner(wins + (wins === 1 ? " WIN" : " WINS"), WHITE, 14.5, 1.1);
    }

    drawLobbyText() {
      if (!this.connected || !this.room) {
        this.banner("TI-KING", LIGHT_YELLOW, 4, 1.6);
        this.banner("CONNECTING...", WHITE, 14);
        return;
      }
      this.banner("TI-KING", LIGHT_YELLOW, 4, 1.6);
      if (this.room.lastKing >= 0) {
        this.banner("LAST TI-KING: " + PLAYER_NAMES[this.room.lastKing], PLAYER_COLOURS[this.room.lastKing], 8, 0.7);
      }
      const free = this.room.slots.some((slot) => !slot.taken);
      if (free) this.banner("JOIN: WASD / TFGH / IJKL / ARROWS / PAD (A)", WHITE, 13, 0.6);
      else this.banner("THE ROOM IS FULL", WHITE, 13, 0.6);
      if (this.mySlots().length) {
        this.banner("ENTER OR START: PLAY", LIGHT_YELLOW, 14.5, 0.6);
        this.banner("ESC: LEAVE   PAD (B): LEAVE", GRAY, 16, 0.6);
      } else if (this.room.slots.some((slot) => slot.taken)) {
        this.banner("WAITING FOR A PLAYER TO START", GRAY, 14.5, 0.6);
      }
    }
  }

  window.tiKing = new Client(document.getElementById("screen"));
})();
