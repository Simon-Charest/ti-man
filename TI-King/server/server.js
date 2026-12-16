// ********************************************************
// TI-King: game server (Node.js, no dependencies)
// ********************************************************
//
// Serves the browser client and runs every game. Each browser opens one
// WebSocket to /ws and joins a room: the one in its link, a new private one,
// or (with neither) the open room with the most players waiting in its lobby.
// A browser can bring up to four local players (key sets or controllers); a
// room holds four player slots in all. A game goes on round after round; anyone
// who asks to play during one watches it and gets a free slot at the start of
// the next round (or of the next game, after a one-player game).
//
//   PORT  port to listen on (default 9940)
//   HOST  address to listen on (default 127.0.0.1; 0.0.0.0 for the LAN)

"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { acceptWebSocket } = require("./websocket");
const { Match, STEP_MS, MAX_PLAYERS, DEFAULT_STAGE, parseStage, stageView, boardSize } = require("../shared/game");

const PORT = Number(process.env.PORT) || 9940;
const HOST = process.env.HOST || "127.0.0.1";
const ROOT = path.join(__dirname, "..");

const CODE_LETTERS = "BCDFGHJKLMNPQRSTVWXZ";
const CODE_RE = /^[A-Z]{4}$/;
const ID_RE = /^[A-Za-z0-9]{8,32}$/;
const DEVICE_RE = /^(key:[0-3]|pad:[0-9]{1,2}|touch:0)$/;
const GRACE_MS = 8000;           // A dropped connection keeps its slots this long.
const HELLO_MS = 10000;
const HEARTBEAT_MS = 25000;
const MAX_MESSAGE = 1024;
const MAX_MESSAGES_PER_SECOND = 60;
const MAX_ROOMS = 1000;
const MAX_CLIENTS_PER_ROOM = 16;

// --- Stages: TI-King's maze and the pyman stages (shared/stages.json) ---

function loadStages() {
  const stages = [DEFAULT_STAGE];
  let list = [];
  try {
    list = JSON.parse(fs.readFileSync(path.join(ROOT, "shared", "stages.json"), "utf8"));
  } catch (e) {
    console.error("TI-King: shared/stages.json could not be read (" + e.message + "); using TI-King's maze only.");
  }
  (Array.isArray(list) ? list : []).forEach((stage, i) => {
    try {
      // Each stage is its rows (older files wrapped them in { tiles }).
      stages.push(parseStage(Array.isArray(stage) ? stage : stage && stage.tiles, "pyman " + (i + 1)));
    } catch (e) {
      console.error("TI-King: skipping stage " + (i + 1) + ": " + e.message);
    }
  });
  return stages;
}

const STAGES = loadStages();

// --- High score: one for the whole server, kept in data/high_score.txt ---
// (TI_KING_DATA moves the folder: the installed service keeps it in
// /var/lib/ti-king, so that deploys do not wipe it.)

const DATA_DIR = process.env.TI_KING_DATA || path.join(ROOT, "data");
const HIGH_SCORE_FILE = path.join(DATA_DIR, "high_score.txt");
let highScore = loadHighScore();
let highScoreTimer = null;

function loadHighScore() {
  try {
    const n = parseInt(fs.readFileSync(HIGH_SCORE_FILE, "utf8").trim(), 10);
    return Number.isSafeInteger(n) && n > 0 ? n : 0;
  } catch (e) {
    return 0;
  }
}

function saveHighScore() {
  clearTimeout(highScoreTimer);
  highScoreTimer = null;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = HIGH_SCORE_FILE + ".tmp";
    fs.writeFileSync(tmp, highScore + "\n");
    fs.renameSync(tmp, HIGH_SCORE_FILE);
  } catch (e) {
    console.error("TI-King: could not write " + HIGH_SCORE_FILE + " (" + e.message + ")");
  }
}

// A player beat it: written a moment later, not on every step.
function raiseHighScore(score) {
  if (score <= highScore) return;
  highScore = score;
  if (!highScoreTimer) highScoreTimer = setTimeout(saveHighScore, 2000);
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    if (highScoreTimer) saveHighScore();
    process.exit(0);
  });
}
const BOARD = boardSize(STAGES);
const STAGE_VIEWS = STAGES.map(stageView);
const randomStage = () => Math.floor(Math.random() * STAGES.length);

// --- Static files: a fixed list, nothing else is served ---

const FILES = {
  "/": ["client/index.html", "text/html; charset=utf-8"],
  "/index.html": ["client/index.html", "text/html; charset=utf-8"],
  "/client.js": ["client/client.js", "text/javascript; charset=utf-8"],
  "/shared/game.js": ["shared/game.js", "text/javascript; charset=utf-8"],
  "/piano.html": ["client/piano.html", "text/html; charset=utf-8"],
  "/shared/music.js": ["shared/music.js", "text/javascript; charset=utf-8"],
  "/shared/music.txt": ["shared/music.txt", "text/plain; charset=utf-8"],
};

function serveStatic(req, res) {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/health") {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("ok\n");
    return;
  }
  const file = FILES[url.pathname];
  if (!file || (req.method !== "GET" && req.method !== "HEAD")) {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found\n");
    return;
  }
  fs.readFile(path.join(ROOT, file[0]), (err, data) => {
    if (err) {
      res.writeHead(500, { "Content-Type": "text/plain" });
      res.end("Server error\n");
      return;
    }
    res.writeHead(200, {
      "Content-Type": file[1],
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(req.method === "HEAD" ? undefined : data);
  });
}

// --- Rooms ---

const rooms = new Map();

// Every browser sees the list of open rooms (and its own, open or not) with
// how many people play in each, a moment after any room changes.
let roomListTimer = null;
function roomList(here) {
  const list = [...rooms.values()]
    .filter((room) => room.clients.size > 0 && (room.open || room === here))
    .map((room) => ({ code: room.code, players: room.slots.filter((s) => s !== null).length }));
  if (!list.some((r) => r.code === here.code)) list.push({ code: here.code, players: 0 });
  return JSON.stringify({ t: "rooms", list: list.sort((a, b) => a.code.localeCompare(b.code)) });
}
function scheduleRoomList() {
  if (roomListTimer) return;
  roomListTimer = setTimeout(() => {
    roomListTimer = null;
    for (const room of rooms.values()) room.broadcast(roomList(room));
  }, 250);
}

function newCode() {
  for (;;) {
    let code = "";
    for (let i = 0; i < 4; i++) code += CODE_LETTERS[crypto.randomInt(CODE_LETTERS.length)];
    if (!rooms.has(code)) return code;
  }
}

function newId() {
  return crypto.randomBytes(12).toString("hex");
}

class Room {
  // open: matchmaking may send new browsers here.
  constructor(code, open) {
    this.code = code;
    this.open = open;
    this.clients = new Map(); // id -> { id, conn, connected, dropTimer }
    this.slots = new Array(MAX_PLAYERS).fill(null); // { client: id, dev }
    this.cpuSlot = -1; // The computer's slot in a one-player game.
    this.tally = [];   // Wins and scores kept when a game is stopped with Esc.
    this.queue = []; // { client: id, dev }, asked during a game, in order
    this.leaving = new Set(); // Slots whose players leave at the next round.
    this.match = null;
    this.loop = null;
    this.lastState = null;
    this.lastKing = -1;
    this.nextStage = randomStage(); // The next game's first stage, shown on the title screen.
  }

  get playing() {
    return this.match !== null;
  }

  // --- Clients ---

  attach(id, conn) {
    let client = this.clients.get(id);
    if (client) {
      clearTimeout(client.dropTimer);
      client.conn = conn;
      client.connected = true;
    } else {
      client = { id, conn, connected: true, dropTimer: null };
      this.clients.set(id, client);
    }
    send(conn, { t: "welcome", room: this.code, id, board: BOARD });
    this.sendRoom();
    conn.send(roomList(this));
    if (this.playing && this.lastState) conn.send(this.lastState);
    return client;
  }

  disconnect(client) {
    client.connected = false;
    client.conn = null;
    client.dropTimer = setTimeout(() => this.remove(client), GRACE_MS);
    this.sendRoom();
  }

  remove(client) {
    this.clients.delete(client.id);
    this.queue = this.queue.filter((q) => q.client !== client.id);
    this.slots.forEach((s, slot) => {
      if (!s || s.client !== client.id) return;
      if (this.match) this.match.drop(slot);
      this.slots[slot] = null;
    });
    if (this.clients.size === 0) {
      this.stop();
      rooms.delete(this.code);
      scheduleRoomList();
      return;
    }
    this.sendRoom();
  }

  // --- Messages from a browser ---

  handle(client, msg) {
    switch (msg.t) {
      case "join":
        if (typeof msg.dev === "string" && DEVICE_RE.test(msg.dev)) this.join(client, msg.dev);
        break;
      case "leave":
        this.leave(client, Number.isInteger(msg.slot) ? msg.slot : -1);
        break;
      case "start":
        this.start(client);
        break;
      case "quit":
        this.quit(client);
        break;
      case "dir":
        if (this.match && this.owns(client, msg.slot) && Number.isInteger(msg.d)) {
          this.match.setWant(msg.slot, msg.d);
        }
        break;
    }
  }

  owns(client, slot) {
    return Number.isInteger(slot) && slot >= 0 && slot < MAX_PLAYERS &&
      this.slots[slot] !== null && this.slots[slot].client === client.id;
  }

  join(client, dev) {
    if (this.slots.some((s) => s && s.client === client.id && s.dev === dev)) return;
    if (this.playing) {
      // Too late for this game: first in line for the next one.
      if (this.queue.some((q) => q.client === client.id && q.dev === dev)) return;
      this.queue.push({ client: client.id, dev });
      this.sendRoom();
      return;
    }
    const slot = this.freeSlot(dev);
    if (slot < 0) return;
    this.slots[slot] = { client: client.id, dev };
    this.sendRoom();
  }

  // WASD, TFGH, IJKL and the arrows are players 1 to 4 when that slot is
  // free; controllers and taken slots get the first free one.
  freeSlot(dev) {
    const key = /^key:([0-3])$/.exec(dev);
    const free = (i) => this.slots[i] === null && i !== this.cpuSlot;
    if (key && free(Number(key[1]))) return Number(key[1]);
    return this.slots.findIndex((s, i) => free(i));
  }

  // When a game ends, the queue takes the free slots in order.
  seatQueue() {
    const waiting = this.queue;
    this.queue = [];
    for (const q of waiting) {
      if (!this.clients.has(q.client)) continue;
      if (this.slots.some((s) => s && s.client === q.client && s.dev === q.dev)) continue;
      const slot = this.freeSlot(q.dev);
      if (slot < 0) {
        this.queue.push(q);
        continue;
      }
      this.slots[slot] = { client: q.client, dev: q.dev };
    }
  }

  // Between rounds, joins and leaves asked during the round take place:
  // players who left go, the queue takes the free slots (the computer
  // makes way as soon as somebody comes), and a player left alone gets the
  // computer back.
  betweenRounds() {
    const match = this.match;
    if (!match || match.solo) return;
    for (const slot of this.leaving) {
      match.removePlayer(slot);
      this.slots[slot] = null;
    }
    this.leaving.clear();
    for (const p of [...match.players]) if (p.gone) match.removePlayer(p.slot);

    this.queue = this.queue.filter((q) => this.clients.has(q.client));
    if (this.queue.length && this.cpuSlot >= 0) {
      match.removePlayer(this.cpuSlot);
      this.cpuSlot = -1;
    }
    const waiting = this.queue;
    this.queue = [];
    for (const q of waiting) {
      const slot = this.freeSlot(q.dev);
      if (slot < 0 || !match.addPlayer(slot)) {
        this.queue.push(q);
        continue;
      }
      this.slots[slot] = { client: q.client, dev: q.dev };
    }

    const people = this.slots.filter((s) => s !== null).length;
    if (people === 1 && this.cpuSlot < 0) {
      this.cpuSlot = this.slots.indexOf(null);
      match.addPlayer(this.cpuSlot);
      match.player(this.cpuSlot).cpu = true;
    } else if (people === 0 && this.cpuSlot >= 0) {
      match.removePlayer(this.cpuSlot); // Nobody left: the game ends.
      this.cpuSlot = -1;
    }
    this.sendRoom();
  }

  get freeSlots() {
    return this.slots.filter((s) => s === null).length;
  }

  // slot -1 frees every slot the browser holds. During a game it takes the
  // browser out of the queue, and its players leave at the next round.
  leave(client, slot) {
    if (this.playing) {
      this.queue = this.queue.filter((q) => q.client !== client.id);
      this.slots.forEach((s, i) => {
        if (s && s.client === client.id && (slot < 0 || slot === i)) this.leaving.add(i);
      });
      this.sendRoom();
      return;
    }
    let changed = false;
    this.slots.forEach((s, i) => {
      if (s && s.client === client.id && (slot < 0 || slot === i)) {
        this.slots[i] = null;
        changed = true;
      }
    });
    if (changed) this.sendRoom();
  }

  start(client) {
    if (this.playing || !this.slots.some((s) => s && s.client === client.id)) return;
    const slots = [];
    this.slots.forEach((s, i) => { if (s) slots.push(i); });
    // Alone, you play against the computer, in the first free slot.
    const cpu = [];
    if (slots.length === 1) {
      this.cpuSlot = this.slots.indexOf(null);
      cpu.push(this.cpuSlot);
      slots.push(this.cpuSlot);
    }
    this.match = new Match(slots, STAGES, cpu, this.nextStage);
    // Back from a game stopped with Esc: the same players keep their scores.
    for (const p of this.match.players) {
      const kept = this.tally[p.slot];
      const s = this.slots[p.slot];
      if (!kept) continue;
      if (p.cpu ? kept.cpu : s && kept.client === s.client && kept.dev === s.dev) {
        p.wins = kept.wins;
        p.score = kept.score;
      }
    }
    this.tally = [];
    this.match.beforeRound = () => this.betweenRounds();
    this.lastState = null;
    this.sendRoom();
    this.loop = setInterval(() => this.step(), STEP_MS);
  }

  // Esc from a player: everyone goes back to the title screen, and the
  // wins and scores so far carry over to the next game.
  quit(client) {
    const match = this.match;
    if (!match || !this.slots.some((s) => s && s.client === client.id)) return;
    this.tally = [];
    for (const p of match.players) {
      const s = this.slots[p.slot];
      if (p.cpu) this.tally[p.slot] = { cpu: true, wins: p.wins, score: p.score };
      else if (s && !p.gone) this.tally[p.slot] = { client: s.client, dev: s.dev, wins: p.wins, score: p.score };
    }
    this.lastKing = match.solo ? -1 : match.leader;
    this.stop();
    this.seatQueue();
    this.sendRoom();
  }

  step() {
    const match = this.match;
    match.update();
    for (const p of match.players) if (!p.cpu) raiseHighScore(p.score);
    const snap = match.snapshot();
    snap.highScore = highScore;
    this.lastState = JSON.stringify(snap);
    this.broadcast(this.lastState);
    if (match.phase === "end") {
      this.lastKing = match.solo ? -1 : match.leader;
      this.stop();
      this.seatQueue();
      this.sendRoom();
    }
  }

  stop() {
    clearInterval(this.loop);
    this.loop = null;
    this.match = null;
    this.cpuSlot = -1;
    // Leaves asked during the game take place now.
    for (const slot of this.leaving) this.slots[slot] = null;
    this.leaving.clear();
    this.nextStage = randomStage();
  }

  // --- Messages to the browsers ---

  broadcast(text) {
    for (const client of this.clients.values()) {
      if (client.connected) client.conn.send(text);
    }
  }

  // The room as each browser sees it: which slots are its own and on which device.
  sendRoom() {
    scheduleRoomList();
    let watchers = 0;
    for (const client of this.clients.values()) {
      if (!this.slots.some((s) => s && s.client === client.id)) watchers++;
    }
    for (const client of this.clients.values()) {
      if (!client.connected) continue;
      send(client.conn, {
        t: "room",
        code: this.code,
        playing: this.playing,
        lastKing: this.lastKing,
        highScore,
        stage: STAGE_VIEWS[this.nextStage],
        open: this.open,
        watchers,
        queued: this.queue.filter((q) => q.client === client.id).map((q) => q.dev),
        queueLength: this.queue.length,
        slots: this.slots.map((s, i) => {
          if (!s) return i === this.cpuSlot ? { taken: true, cpu: true } : { taken: false };
          const owner = this.clients.get(s.client);
          const mine = s.client === client.id;
          const kept = this.tally[i];
          const same = kept && kept.client === s.client && kept.dev === s.dev;
          return {
            taken: true, mine, dev: mine ? s.dev : null, online: Boolean(owner && owner.connected),
            wins: same ? kept.wins : 0, score: same ? kept.score : 0,
          };
        }),
      });
    }
  }
}

function send(conn, obj) {
  conn.send(JSON.stringify(obj));
}

// Matchmaking: an open room in its lobby with a free slot, the fullest first
// (ties: the oldest), so arriving players gather instead of spreading out.
function findOpenRoom() {
  let best = null;
  for (const room of rooms.values()) {
    if (!room.open || room.playing || room.freeSlots === 0) continue;
    if (room.clients.size >= MAX_CLIENTS_PER_ROOM) continue;
    if (!best || room.freeSlots < best.freeSlots) best = room;
  }
  return best;
}

// --- Connections ---

const connections = new Set();

function onConnection(conn) {
  connections.add(conn);
  let room = null, client = null;
  let windowStart = Date.now(), count = 0;
  const helloTimer = setTimeout(() => conn.close(1008, "hello expected"), HELLO_MS);

  conn.on("message", (text) => {
    const now = Date.now();
    if (now - windowStart >= 1000) { windowStart = now; count = 0; }
    if (++count > MAX_MESSAGES_PER_SECOND) return;
    let msg;
    try {
      msg = JSON.parse(text);
    } catch (e) {
      return;
    }
    if (!msg || typeof msg !== "object") return;
    if (client) {
      room.handle(client, msg);
      return;
    }
    if (msg.t !== "hello") return;
    clearTimeout(helloTimer);

    // The room in the link, a new private room, or the best open room.
    let code = typeof msg.room === "string" ? msg.room.toUpperCase() : "";
    const linked = CODE_RE.test(code);
    if (linked) room = rooms.get(code) || null;
    else if (msg.new !== true) room = findOpenRoom();
    if (!room) {
      if (rooms.size >= MAX_ROOMS) return conn.close(1013, "server full");
      if (!linked) code = newCode();
      // A link to a room that is gone makes it again, as a private room.
      room = new Room(code, !linked && msg.new !== true);
      rooms.set(code, room);
    }
    // A known id that is offline gets its slots back; a duplicated tab gets a new id.
    let id = typeof msg.id === "string" && ID_RE.test(msg.id) ? msg.id : newId();
    const known = room.clients.get(id);
    if (known && known.connected) id = newId();
    if (!known && room.clients.size >= MAX_CLIENTS_PER_ROOM) return conn.close(1013, "room full");
    client = room.attach(id, conn);
  });

  conn.on("close", () => {
    clearTimeout(helloTimer);
    connections.delete(conn);
    if (client && client.conn === conn) room.disconnect(client);
  });
}

// --- Start ---

const server = http.createServer(serveStatic);

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname !== "/ws") {
    socket.destroy();
    return;
  }
  const conn = acceptWebSocket(req, socket, head, MAX_MESSAGE);
  if (conn) onConnection(conn);
});

// Pings keep proxies from closing quiet connections and find dead ones.
setInterval(() => {
  for (const conn of connections) {
    if (!conn.alive) conn.terminate();
    else conn.ping();
  }
}, HEARTBEAT_MS).unref();

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(`TI-King: port ${PORT} is already in use by another program. ` +
      "Stop that program, or choose another port with the PORT variable.");
  } else {
    console.error("TI-King: " + err.message);
  }
  process.exit(1);
});

// Tests load this file to drive a Room directly, without listening.
if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`TI-King server on http://${HOST}:${PORT}/ with ${STAGES.length} stages`);
  });
}

module.exports = { server, rooms, Room };
