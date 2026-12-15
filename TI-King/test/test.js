// TI-King tests: the maze, the rules and the server, with no test framework.
// Run with `npm test` (Node 22 or later for the WebSocket client).

"use strict";

const assert = require("assert");
const { spawn } = require("child_process");
const path = require("path");
const G = require("../shared/game");
const STAGE_LIST = require("../shared/stages.json");
const STAGES = [G.DEFAULT_STAGE, ...STAGE_LIST.map((st, i) => G.parseStage(st.tiles, "pyman " + (i + 1)))];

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

  await test("all 15 pyman stages load, every start reaching the others", () => {
    assert.strictEqual(STAGE_LIST.length, 15);
    assert.strictEqual(STAGES.length, 16);
    for (const st of STAGES) {
      assert.strictEqual(st.starts.length, 4, st.name);
      assert.ok(st.spawns.length >= 1, st.name);
      assert.ok(st.hasPower || st.pelletTiles.length > 0, st.name + " has nowhere for a power pellet");
    }
    assert.deepStrictEqual(G.boardSize(STAGES), { rows: 22, cols: 29 });
  });

  await test("random games of 1 to 4 players run to the end", () => {
    for (let game = 0; game < 200; game++) {
      const count = 1 + (game % 4);
      const slots = [0, 1, 2, 3].sort(() => Math.random() - 0.5).slice(0, count);
      const m = new G.Match(slots, STAGES, count > 1 && game % 3 === 0 ? [slots[count - 1]] : []);
      const seen = new Set();
      let steps = 0;
      let round = m.round;
      while (m.phase !== "end" && steps < 200000) {
        // Rounds never run out, so players leave one by one after round 3.
        if (m.round !== round) {
          round = m.round;
          const present = m.present;
          if (round > 3 && present.length) m.drop(present[Math.floor(Math.random() * present.length)].slot);
        }
        for (const slot of slots) if (Math.random() < 0.2) m.setWant(slot, 1 + Math.floor(Math.random() * 4));
        if (count > 1 && game % 10 === 0 && steps === 300) m.drop(slots[0]);
        m.update();
        const snap = m.snapshot();
        assert.strictEqual(snap.maze.length, snap.rows * snap.cols);
        seen.add(snap.stage);
        for (const p of m.players) {
          if (!p.alive) continue;
          const cell = m.map[p.r][p.c];
          assert.ok(cell !== G.WALL && cell !== G.GATE, m.stage.name + ": player in a wall at " + p.r + "," + p.c);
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
      if (m.round > 1) assert.ok(seen.size > 1, "the stage changes between rounds");
      if (count > 1) {
        const wins = m.players.map((p) => p.wins);
        const total = wins.reduce((a, b) => a + b, 0);
        assert.ok(total <= m.round, "more wins than rounds");
        if (m.leader >= 0) assert.ok(m.player(m.leader).wins === Math.max(...wins));
      }
    }
  });

  await test("players start 1 bottom left, 2 bottom right, 3 top right, 4 top left", () => {
    for (const stage of STAGES) {
      const [p1, p2, p3, p4] = stage.starts;
      assert.ok(p1[0] > p3[0] && p2[0] > p4[0], stage.name + ": 1 and 2 below 3 and 4");
      assert.ok(p1[1] < p2[1] && p4[1] < p3[1], stage.name + ": 1 and 4 left of 2 and 3");
    }
  });

  await test("rounds go on past 3 wins, and newcomers join at the next round", () => {
    const m = new G.Match([0, 1]);
    for (const p of m.players) p.wins = 5;
    let rounds = 0, added = false;
    m.beforeRound = () => { if (!added) added = m.addPlayer(3); };
    for (let steps = 0; rounds < 3 && steps < 100000; steps++) {
      const before = m.round;
      m.update();
      if (m.round !== before) rounds++;
      assert.notStrictEqual(m.phase, "end", "the game ended");
    }
    assert.strictEqual(rounds, 3);
    assert.ok(added && m.player(3) && m.player(3).alive !== undefined, "player 4 joined");
    assert.strictEqual(m.present.length, 3);
    assert.ok(m.players.reduce((a, p) => a + p.wins, 0) >= 10);
    m.drop(0); m.drop(3);
    for (let steps = 0; m.phase !== "end" && steps < 100000; steps++) m.update();
    assert.strictEqual(m.phase, "end", "ends once one player is left");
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

  await test("a player standing still bounces away too", () => {
    const m = new G.Match([0, 1]);
    m.phase = "playing";
    m.ghostLimit = 0;
    const [a, b] = m.players;
    a.r = 4; a.c = 5; a.dir = a.want = 2; // Moving right into b.
    b.r = 4; b.c = 6; b.dir = b.want = 0; // Standing still.
    m.update();
    assert.ok(m.events.includes("bump"));
    assert.deepStrictEqual([a.c, a.dir, b.c, b.dir], [5, 4, 6, 2]);
    m.update();
    assert.deepStrictEqual([a.c, b.c], [4, 7], "both move apart");
  });

  await test("stages wrap at the top and bottom edges", () => {
    const stage = STAGES[1]; // pyman 1: openings in the top and bottom rows.
    assert.strictEqual(stage.cells[0][3], G.EMPTY);
    const m = new G.Match([0], [stage]);
    m.phase = "playing";
    m.ghostLimit = 0;
    const p = m.players[0];
    p.r = 0; p.c = 3; p.dir = p.want = 1;
    m.update();
    assert.deepStrictEqual([p.r, p.c], [stage.rows - 1, 3]);
  });

  await test("stages without power pellets get one at a random free spot", () => {
    const stage = STAGES[1];
    assert.ok(!stage.hasPower);
    const m = new G.Match([0, 1], [stage]);
    m.phase = "playing";
    m.ghostLimit = 0;
    for (let i = 0; i < 60 && !m.pellet; i++) m.update();
    assert.ok(m.pellet, "a pellet appeared");
    const tiles = m.map.flatMap((row, r) => row.map((cell, c) => (cell === G.POWER ? [r, c] : null))).filter(Boolean);
    assert.strictEqual(tiles.length, 1);
    assert.ok(stage.pelletTiles.some(([r, c]) => r === tiles[0][0] && c === tiles[0][1]));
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
      // The arrows are player 4; the pad took the first free slot.
      assert.deepStrictEqual(roomB.slots.map((s) => s.taken), [true, true, false, true]);
      assert.strictEqual(roomB.slots[0].dev, null, "other browsers' devices stay private");

      // B steering A's slot is ignored; A starts the game.
      a.json({ t: "start" });
      await b.wait((m) => m.t === "room" && m.playing);
      const ready = await a.wait((m) => m.t === "state");
      const start = ready.players.find((p) => p.slot === 0);
      b.json({ t: "dir", slot: 0, d: 3 });
      a.json({ t: "dir", slot: 0, d: 2 });
      b.json({ t: "dir", slot: 3, d: 2 });
      const playing = await a.wait((m) => m.t === "state" && m.phase === "playing" &&
        m.players.find((p) => p.slot === 0).c !== start.c, 8000);
      assert.strictEqual(playing.players.length, 3);
      const moved = playing.players.find((p) => p.slot === 0);
      assert.strictEqual(moved.r, start.r, "player 1 went right, not down");
      assert.strictEqual(moved.c, start.c + 1);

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
      const dropped = await a.wait((m) => m.t === "state" && m.players.find((p) => p.slot === 3).gone, 15000);
      assert.ok(!dropped.players.find((p) => p.slot === 3).alive);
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

      // A plays alone, against the computer in the first free slot; B
      // presses during the game and is queued.
      a.json({ t: "start" });
      const playing = await b.wait((m) => m.t === "room" && m.playing);
      assert.deepStrictEqual(playing.slots.map((s) => Boolean(s.cpu)), [false, true, false, false]);
      const first = await b.wait((m) => m.t === "state");
      assert.deepStrictEqual(first.players.map((pl) => [pl.slot, pl.cpu]), [[0, false], [1, true]]);
      assert.strictEqual(first.solo, false);
      b.json({ t: "join", dev: "pad:0" });
      const queued = await b.wait((m) => m.t === "room" && m.queued.includes("pad:0"));
      assert.ok(!queued.slots.some((s) => s.mine), "no slot during the game");

      // While that room plays, a newcomer gets a fresh open room.
      const d = await hello("dddddddddddd");
      assert.ok(d.room !== a.room && d.room !== p.room);

      // A leaves: after the grace period the computer wins the round, and B
      // takes A's slot for the next one.
      a.close();
      const seated = await b.wait((m) => m.t === "room" && m.playing && m.slots.some((s) => s.mine && s.dev === "pad:0"), 20000);
      assert.ok(seated.slots[0].mine, "B plays P1");
      await b.wait((m) => m.t === "state" && m.players.some((pl) => pl.slot === 0 && !pl.gone && !pl.cpu), 5000);
      for (const ws of [b, c, d, p]) ws.close();
    } finally {
      server.kill();
    }
  });

  console.log(failures ? failures + " test(s) failed" : "all tests passed");
  process.exitCode = failures ? 1 : 0;
})();
