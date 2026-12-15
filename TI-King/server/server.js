// ********************************************************
// TI-King: game server (Node.js, no dependencies)
// ********************************************************
//
// Serves the browser client and runs every game. Each browser opens one
// WebSocket to /ws and joins a room by its four-letter code; it can bring up
// to four local players (key sets or controllers). A room holds four player
// slots in all. Players join only in the lobby, between games; anyone who
// arrives during a game watches until it ends.
//
//   PORT  port to listen on (default 9940)
//   HOST  address to listen on (default 127.0.0.1; 0.0.0.0 for the LAN)

"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { acceptWebSocket } = require("./websocket");
const { Match, STEP_MS, MAX_PLAYERS } = require("../shared/game");

const PORT = Number(process.env.PORT) || 9940;
const HOST = process.env.HOST || "127.0.0.1";
const ROOT = path.join(__dirname, "..");

const CODE_LETTERS = "BCDFGHJKLMNPQRSTVWXZ";
const CODE_RE = /^[A-Z]{4}$/;
const ID_RE = /^[A-Za-z0-9]{8,32}$/;
const DEVICE_RE = /^(key:[0-3]|pad:[0-9]{1,2})$/;
const GRACE_MS = 8000;           // A dropped connection keeps its slots this long.
const HELLO_MS = 10000;
const HEARTBEAT_MS = 25000;
const MAX_MESSAGE = 1024;
const MAX_MESSAGES_PER_SECOND = 60;
const MAX_ROOMS = 1000;
const MAX_CLIENTS_PER_ROOM = 16;

// --- Static files: a fixed list, nothing else is served ---

const FILES = {
  "/": ["client/index.html", "text/html; charset=utf-8"],
  "/index.html": ["client/index.html", "text/html; charset=utf-8"],
  "/client.js": ["client/client.js", "text/javascript; charset=utf-8"],
  "/shared/game.js": ["shared/game.js", "text/javascript; charset=utf-8"],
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
  constructor(code) {
    this.code = code;
    this.clients = new Map(); // id -> { id, conn, connected, dropTimer }
    this.slots = new Array(MAX_PLAYERS).fill(null); // { client: id, dev }
    this.match = null;
    this.loop = null;
    this.lastState = null;
    this.lastKing = -1;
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
    send(conn, { t: "welcome", room: this.code, id });
    this.sendRoom();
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
    this.slots.forEach((s, slot) => {
      if (!s || s.client !== client.id) return;
      if (this.match) this.match.drop(slot);
      this.slots[slot] = null;
    });
    if (this.clients.size === 0) {
      this.stop();
      rooms.delete(this.code);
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
    if (this.playing) return;
    if (this.slots.some((s) => s && s.client === client.id && s.dev === dev)) return;
    const slot = this.slots.indexOf(null);
    if (slot < 0) return;
    this.slots[slot] = { client: client.id, dev };
    this.sendRoom();
  }

  // slot -1 frees every slot the browser holds.
  leave(client, slot) {
    if (this.playing) return;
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
    this.match = new Match(slots);
    this.lastState = null;
    this.sendRoom();
    this.loop = setInterval(() => this.step(), STEP_MS);
  }

  step() {
    const match = this.match;
    match.update();
    this.lastState = JSON.stringify(match.snapshot());
    this.broadcast(this.lastState);
    if (match.phase === "end") {
      this.lastKing = match.solo ? -1 : match.king;
      this.stop();
      this.sendRoom();
    }
  }

  stop() {
    clearInterval(this.loop);
    this.loop = null;
    this.match = null;
  }

  // --- Messages to the browsers ---

  broadcast(text) {
    for (const client of this.clients.values()) {
      if (client.connected) client.conn.send(text);
    }
  }

  // The room as each browser sees it: which slots are its own and on which device.
  sendRoom() {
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
        watchers,
        slots: this.slots.map((s) => {
          if (!s) return { taken: false };
          const owner = this.clients.get(s.client);
          const mine = s.client === client.id;
          return { taken: true, mine, dev: mine ? s.dev : null, online: Boolean(owner && owner.connected) };
        }),
      });
    }
  }
}

function send(conn, obj) {
  conn.send(JSON.stringify(obj));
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

    // Join the room in the link, or start a new one.
    let code = typeof msg.room === "string" ? msg.room.toUpperCase() : "";
    room = CODE_RE.test(code) ? rooms.get(code) : null;
    if (!room) {
      if (rooms.size >= MAX_ROOMS) return conn.close(1013, "server full");
      if (!CODE_RE.test(code)) code = newCode();
      room = new Room(code);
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

server.listen(PORT, HOST, () => {
  console.log(`TI-King server on http://${HOST}:${PORT}/`);
});

module.exports = { server, rooms };
