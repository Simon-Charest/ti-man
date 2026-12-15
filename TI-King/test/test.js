// TI-King tests: the maze, the rules and the server, with no test framework.
// Run with `npm test` (Node 22 or later for the WebSocket client).

"use strict";

const assert = require("assert");
const { spawn } = require("child_process");
const path = require("path");
const G = require("../shared/game");

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log("ok   " + name);
  } catch (e) {
    failures++;
    console.log("FAIL " + name + "\n     " + (e.stack || e));
  }
}

const open = (ch) => ch !== "#" && ch !== "-";
const at = (r, c) => (r < 0 || r >= G.ROWS ? "#" : G.MAZE[r][(c + G.COLS) % G.COLS]);
const inPen = (r, c) => G.MAZE[r][c] === "G";

function startServer() {
  const port = 39000 + Math.floor(Math.random() * 1000);
  const server = spawn(process.execPath, [path.join(__dirname, "..", "server", "server.js")], {
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  return new Promise((resolve) => server.stdout.once("data", () => resolve({ port, server })));
}

function connectTo(port) {
  const connect = () => new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const inbox = [];
    const waiters = [];
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      inbox.push(msg);
      for (const w of [...waiters]) if (w.test(msg)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(msg); }
    };
    ws.wait = (test, ms = 5000) => {
      const found = inbox.find(test);
      if (found) { inbox.splice(inbox.indexOf(found), 1); return Promise.resolve(found); }
      return new Promise((res, rej) => {
        const w = { test, resolve: res };
        waiters.push(w);
        setTimeout(() => rej(new Error("timed out waiting")), ms);
      });
    };
    ws.json = (obj) => ws.send(JSON.stringify(obj));
    ws.inbox = inbox;
    ws.onopen = () => resolve(ws);
    ws.onerror = reject;
  });
  return connect();
}

(async () => {
  await test("maze rows are all the same width", () => {
    for (const row of G.MAZE) assert.strictEqual(row.length, G.COLS);
  });

  await test("maze is symmetric left-right and (apart from the gate) top-bottom", () => {
    for (let r = 0; r < G.ROWS; r++) {
      assert.strictEqual(G.MAZE[r], [...G.MAZE[r]].reverse().join(""), "row " + r);
      const mirror = G.MAZE[G.ROWS - 1 - r].replace("-", "#");
      assert.strictEqual(G.MAZE[r].replace("-", "#"), mirror, "row " + r);
    }
  });

  await test("every open tile is reachable from every corner, with no dead ends", () => {
    const start = G.CORNERS[0];
    const seen = new Set([start.join()]);
    const queue = [start];
    while (queue.length) {
      const [r, c] = queue.shift();
      for (let d = 1; d <= 4; d++) {
        const nr = r + G.DR[d], nc = (c + G.DC[d] + G.COLS) % G.COLS;
        if (!open(at(nr, nc)) || seen.has(nr + "," + nc)) continue;
        seen.add(nr + "," + nc);
        queue.push([nr, nc]);
      }
    }
    for (let r = 0; r < G.ROWS; r++) {
      for (let c = 0; c < G.COLS; c++) {
        if (!open(G.MAZE[r][c]) || inPen(r, c)) continue;
        assert.ok(seen.has(r + "," + c), "unreachable " + r + "," + c);
        let exits = 0;
        for (let d = 1; d <= 4; d++) if (open(at(r + G.DR[d], c + G.DC[d]))) exits++;
        assert.ok(exits >= 2, "dead end at " + r + "," + c);
      }
    }
    for (const [r, c] of G.CORNERS) assert.strictEqual(G.MAZE[r][c], ".");
  });

  await test("random games of 1 to 4 players run to the end", () => {
    for (let game = 0; game < 200; game++) {
      const count = 1 + (game % 4);
      const slots = [0, 1, 2, 3].sort(() => Math.random() - 0.5).slice(0, count);
      const m = new G.Match(slots);
      let steps = 0;
      while (m.phase !== "end" && steps < 200000) {
        for (const slot of slots) if (Math.random() < 0.2) m.setWant(slot, 1 + Math.floor(Math.random() * 4));
        if (count > 1 && game % 10 === 0 && steps === 300) m.drop(slots[0]);
        m.update();
        const snap = m.snapshot();
        assert.strictEqual(snap.maze.length, G.ROWS * G.COLS);
        for (const p of m.players) {
          if (!p.alive) continue;
          assert.ok(open(at(p.r, p.c)) && !inPen(p.r, p.c), "player in a wall at " + p.r + "," + p.c);
        }
        const alive = m.players.filter((p) => p.alive);
        for (let i = 0; i < alive.length; i++) {
          for (let j = i + 1; j < alive.length; j++) {
            assert.ok(alive[i].r !== alive[j].r || alive[i].c !== alive[j].c, "two players on one tile");
          }
        }
        steps++;
      }
      assert.strictEqual(m.phase, "end", "game " + game + " did not end");
      if (count > 1) {
        assert.ok(m.king >= 0, "no TI-King");
        const king = m.player(m.king);
        assert.ok(!king.gone);
        assert.ok(king.wins >= G.WINS_TO_CROWN || m.players.filter((p) => !p.gone).length === 1);
      }
    }
  });

  await test("a powered player eats an unpowered one; equal ones bounce", () => {
    const m = new G.Match([0, 1]);
    m.phase = "playing";
    const [a, b] = m.players;
    for (const g of m.ghosts) g.state = 0;
    a.r = 4; a.c = 5; b.r = 4; b.c = 7;
    a.dir = a.want = 2; b.dir = b.want = 4;
    m.update(); // a -> 6, b -> 6: same tile, bounce.
    assert.ok(a.alive && b.alive);
    assert.deepStrictEqual([a.c, b.c], [5, 7]);
    assert.ok(m.events.includes("bump"));
    a.power = 20;
    a.dir = a.want = 2; b.dir = b.want = 4;
    m.update();
    assert.ok(a.alive && !b.alive);
    assert.ok(m.events.includes("eatplayer"));
    assert.strictEqual(m.phase, "round");
    assert.strictEqual(m.winner, 0);
    assert.strictEqual(a.wins, 1);
  });

  await test("server: two browsers join, play, steer and watch", async () => {
    if (typeof WebSocket === "undefined") {
      console.log("     (skipped: needs Node 22 or later)");
      return;
    }
    const { port, server } = await startServer();
    const connect = () => connectTo(port);
    try {
      const page = await fetch(`http://127.0.0.1:${port}/`);
      assert.strictEqual(page.status, 200);
      assert.ok((await page.text()).includes("<title>TI-King</title>"));
      assert.strictEqual((await fetch(`http://127.0.0.1:${port}/../server/server.js`)).status, 404);
      assert.strictEqual((await fetch(`http://127.0.0.1:${port}/shared/game.js`)).status, 200);

      // Browser A makes a room and brings two local players.
      const a = await connect();
      a.json({ t: "hello", id: "aaaaaaaaaaaa" });
      const welcome = await a.wait((m) => m.t === "welcome");
      assert.match(welcome.room, /^[A-Z]{4}$/);
      a.json({ t: "join", dev: "key:0" });
      a.json({ t: "join", dev: "pad:0" });
      a.json({ t: "join", dev: "key:0" }); // Same device twice: ignored.
      await a.wait((m) => m.t === "room" && m.slots.filter((s) => s.mine).length === 2);

      // Browser B joins by the room code with one player.
      const b = await connect();
      b.json({ t: "hello", id: "bbbbbbbbbbbb", room: welcome.room });
      await b.wait((m) => m.t === "welcome" && m.room === welcome.room);
      b.json({ t: "join", dev: "key:3" });
      const roomB = await b.wait((m) => m.t === "room" && m.slots.some((s) => s.mine));
      assert.deepStrictEqual(roomB.slots.map((s) => s.taken), [true, true, true, false]);
      assert.strictEqual(roomB.slots[0].dev, null, "other browsers' devices stay private");

      // B steering A's slot is ignored; A starts the game.
      a.json({ t: "start" });
      await b.wait((m) => m.t === "room" && m.playing);
      b.json({ t: "dir", slot: 0, d: 3 });
      a.json({ t: "dir", slot: 0, d: 2 });
      b.json({ t: "dir", slot: 2, d: 2 });
      const playing = await a.wait((m) => m.t === "state" && m.phase === "playing" && m.players[0].c > 1, 8000);
      assert.strictEqual(playing.players.length, 3);
      assert.strictEqual(playing.players[0].r, 1, "player 1 went right, not down");

      // A latecomer only watches, and cannot join until the game ends.
      const c = await connect();
      c.json({ t: "hello", id: "cccccccccccc", room: welcome.room });
      await c.wait((m) => m.t === "room" && m.playing);
      c.json({ t: "join", dev: "key:1" });
      await c.wait((m) => m.t === "state");
      await new Promise((r) => setTimeout(r, 300));
      assert.ok(!c.inbox.some((m) => m.t === "room" && m.slots.some((s) => s.mine)), "joined mid-game");

      // B leaves for good: its player is out once the grace period ends.
      b.close();
      const dropped = await a.wait((m) => m.t === "state" && m.players.find((p) => p.slot === 2).gone, 15000);
      assert.ok(!dropped.players.find((p) => p.slot === 2).alive);
      a.close();
      c.close();
    } finally {
      server.kill();
    }
  });

  await test("server: matchmaking, private rooms and the next-game queue", async () => {
    if (typeof WebSocket === "undefined") {
      console.log("     (skipped: needs Node 22 or later)");
      return;
    }
    const { port, server } = await startServer();
    const hello = async (id, extra = {}) => {
      const ws = await connectTo(port);
      ws.json({ t: "hello", id, ...extra });
      ws.room = (await ws.wait((m) => m.t === "welcome")).room;
      return ws;
    };
    try {
      // Browsers without a link gather in the same open room.
      const a = await hello("aaaaaaaaaaaa");
      a.json({ t: "join", dev: "key:0" });
      await a.wait((m) => m.t === "room" && m.slots[0].mine && m.open);
      const b = await hello("bbbbbbbbbbbb");
      assert.strictEqual(b.room, a.room, "matched into the open room");

      // "New room" makes a private room, which matchmaking never fills.
      const p = await hello("pppppppppppp", { new: true });
      assert.notStrictEqual(p.room, a.room);
      assert.strictEqual((await p.wait((m) => m.t === "room")).open, false);
      const c = await hello("cccccccccccc");
      assert.strictEqual(c.room, a.room, "matched past the private room");

      // A plays alone; B presses during the game and is queued.
      a.json({ t: "start" });
      await b.wait((m) => m.t === "room" && m.playing);
      b.json({ t: "join", dev: "pad:0" });
      const queued = await b.wait((m) => m.t === "room" && m.queued.includes("pad:0"));
      assert.ok(!queued.slots.some((s) => s.mine), "no slot during the game");

      // While that room plays, a newcomer gets a fresh open room.
      const d = await hello("dddddddddddd");
      assert.ok(d.room !== a.room && d.room !== p.room);

      // A leaves: the game ends after the grace period and B takes the slot.
      a.close();
      await b.wait((m) => m.t === "room" && !m.playing && m.slots.some((s) => s.mine && s.dev === "pad:0"), 15000);
      for (const ws of [b, c, d, p]) ws.close();
    } finally {
      server.kill();
    }
  });

  console.log(failures ? failures + " test(s) failed" : "all tests passed");
  process.exitCode = failures ? 1 : 0;
})();
