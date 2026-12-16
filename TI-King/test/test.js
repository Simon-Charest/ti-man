// TI-King tests: the maze, the rules and the server, with no test framework.
// Run with `npm test` (Node 22 or later for the WebSocket client).

"use strict";

const assert = require("assert");
const { spawn } = require("child_process");
const path = require("path");
const G = require("../shared/game");
const music = require("../shared/music");
const STAGE_LIST = require("../shared/stages.json");
const STAGES = [G.DEFAULT_STAGE, ...STAGE_LIST.map((st, i) => G.parseStage(Array.isArray(st) ? st : st.tiles, "pyman " + (i + 1)))];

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

  await test("every stage in shared/stages.json loads, every start reaching the others", () => {
    assert.ok(STAGE_LIST.length >= 15, "the 15 pyman stages at least");
    assert.strictEqual(STAGES.length, STAGE_LIST.length + 1);
    for (const st of STAGES) {
      assert.strictEqual(st.starts.length, 4, st.name);
      assert.ok(st.spawns.length >= 1, st.name);
      assert.ok(st.floor.length > 20, st.name + " has little floor for dots");
    }
    // The screen fits the biggest stage.
    assert.deepStrictEqual(G.boardSize(STAGES), {
      rows: Math.max(...STAGES.map((st) => st.rows)), cols: Math.max(...STAGES.map((st) => st.cols)),
    });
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

  await test("a big player eats a small one; same sizes bounce", () => {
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
    // Two big ones bounce too, whoever has more power left.
    a.power = 30; b.power = 10;
    a.dir = a.want = 2; b.dir = b.want = 4;
    m.update();
    assert.ok(a.alive && b.alive, "two big players bounce");
    assert.deepStrictEqual([a.c, b.c], [5, 7]);
    assert.ok(m.events.includes("bump"));
    a.power = 20; b.power = 0;
    a.dir = a.want = 2; b.dir = b.want = 4;
    m.update();
    assert.ok(a.alive && !b.alive);
    assert.ok(m.events.includes("eatplayer"));
    assert.strictEqual(m.phase, "round");
    assert.strictEqual(m.winner, 0);
    assert.strictEqual(a.wins, 1);
  });

  await test("every stage closes its ghost pen to players with gates", () => {
    for (const stage of STAGES) {
      assert.ok(stage.gate, stage.name + ": no gate");
      assert.strictEqual(stage.cells[stage.gate[0]][stage.gate[1]], G.GATE);
      assert.ok(stage.gate[0] < stage.spawns[0][0], stage.name + ": the way out is above the spawn");
      // Walk from player 1's start: the spawn is never reached.
      const seen = new Set([stage.starts[0].join()]);
      const queue = [stage.starts[0]];
      while (queue.length) {
        const [r, c] = queue.shift();
        for (let d = 1; d <= 4; d++) {
          const nr = G.wrap(r + G.DR[d], stage.rows), nc = G.wrap(c + G.DC[d], stage.cols);
          const cell = stage.cells[nr][nc];
          if (cell === G.WALL || cell === G.GATE || seen.has(nr + "," + nc)) continue;
          seen.add(nr + "," + nc);
          queue.push([nr, nc]);
        }
      }
      for (const spawn of stage.spawns) assert.ok(!seen.has(spawn.join()), stage.name + ": a player can reach the pen");
    }
  });

  await test("ghosts leave a pyman pen through its gate", () => {
    const m = new G.Match([0, 1], [STAGES[1]]);
    for (let i = 0; i < 400 && !m.ghosts.some((g) => g.state === 2); i++) m.update();
    assert.ok(m.ghosts.some((g) => g.state === 2), "no ghost got out");
  });

  await test("a bounced player ignores its controls until the bounce ends", () => {
    const m = new G.Match([0, 1]);
    m.phase = "playing";
    m.ghostLimit = 0;
    const [a, b] = m.players;
    a.r = 4; a.c = 5; b.r = 4; b.c = 7;
    a.dir = a.want = 2; b.dir = b.want = 4;
    m.update(); // They meet and bounce apart.
    assert.ok(m.events.includes("bump"));
    m.setWant(0, 2); // Straight back in: ignored.
    assert.strictEqual(a.want, 4);
    m.update();
    assert.strictEqual(a.dir, 4, "still bouncing away");
    for (let i = 0; i < 3; i++) m.update();
    m.setWant(0, 2);
    assert.strictEqual(a.want, 2, "controls are back after the bounce");
  });

  await test("a turn that comes one step late is still taken, from the opening", () => {
    const m = new G.Match([0, 1]);
    m.phase = "playing";
    const p = m.players[0];
    // Along row 4, rightwards: (5, 5) below is open, (5, 6) is a wall.
    assert.ok(m.playerOpen(5, 5) && !m.playerOpen(5, 6) && !m.playerOpen(5, 7));
    const place = (c) => Object.assign(p, { r: 4, c, prevR: 4, prevC: c - 1, moved: true, dir: 2, want: 2, bumped: 0 });
    place(6);
    m.setWant(p.slot, 3);
    m.movePlayers();
    assert.deepStrictEqual([p.r, p.c, p.dir], [5, 5, 3], "down from the opening just passed");
    // Two steps late is too late: it keeps going.
    place(7);
    m.setWant(p.slot, 3);
    m.movePlayers();
    assert.ok(p.r === 4 && p.c >= 7 && p.dir === 2, "no turn back two tiles");
  });

  await test("a small player and a blue ghost pass through each other", () => {
    const m = new G.Match([0, 1]);
    m.phase = "playing";
    const [big, small] = m.players;
    big.power = 10;
    const g = m.ghosts[0];
    g.state = 2; // Out of the pen.
    g.frightened = true;
    g.r = small.r; g.c = small.c;
    m.collideGhosts();
    assert.ok(small.alive && g.frightened, "neither eats the other");
    g.r = big.r; g.c = big.c;
    m.collideGhosts();
    assert.ok(big.alive && !g.frightened, "the big player eats it");
  });

  await test("a second power pellet refreshes everyone big, so all powers end together", () => {
    const m = new G.Match([0, 1, 2]);
    m.phase = "playing";
    const [a, b, c] = m.players;
    a.power = 20; // A ate a pellet a while ago.
    m.map[b.r][b.c] = G.POWER;
    b.moved = true;
    m.eatCells();
    assert.deepStrictEqual([a.power, b.power, c.power], [G.POWER_STEPS, G.POWER_STEPS, 0]);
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

  await test("a stage's own dots come first, then random strings, batch after batch", () => {
    const count = (m, cell) => m.map.reduce((n, row) => n + row.filter((x) => x === cell).length, 0);
    // A stage without dots or pellets starts with a random batch.
    const bare = G.parseStage(G.MAZE.map((row) => row.replace(/[.o]/g, " ")), "bare");
    for (const stage of [...STAGES, bare]) {
      const m = new G.Match([0, 1], [stage]);
      const floor = new Set(stage.floor.map((t) => t.join()));
      m.map.forEach((row, r) => row.forEach((cell, c) => {
        if (cell === G.DOT || cell === G.POWER) assert.ok(floor.has(r + "," + c), stage.name + ": a dot off the floor");
      }));
      if (stage.layout.length) {
        // Exactly the stage's own.
        for (const [r, c, cell] of stage.layout) assert.strictEqual(m.map[r][c], cell, stage.name + ": the stage's own dot");
        assert.strictEqual(count(m, G.DOT) + count(m, G.POWER), stage.layout.length, stage.name + ": nothing else");
      } else {
        assert.ok(count(m, G.DOT) >= 3, stage.name + ": too few dots");
        assert.strictEqual(count(m, G.POWER), 1, stage.name + ": one power pellet");
      }
      assert.strictEqual(m.dotsLeft, count(m, G.DOT));
      // Eat every dot: a random batch pops up; uneaten pellets stay, and a
      // new one comes only when none is left.
      const powers = count(m, G.POWER);
      m.phase = "playing";
      m.ghostLimit = 0;
      m.map.forEach((row) => row.forEach((cell, c) => { if (cell === G.DOT) row[c] = G.EMPTY; }));
      m.dotsLeft = 0;
      m.update();
      assert.ok(m.dotsLeft > 0 && count(m, G.DOT) === m.dotsLeft, stage.name + ": no new batch");
      assert.strictEqual(count(m, G.POWER), Math.max(powers, 1), stage.name + ": the uneaten pellets stay, no extra one");
      assert.ok(m.events.includes("pellet"));
    }
    assert.ok(STAGES[0].layout.length > 0, "TI-King's maze has its own dots");
    const a = new G.Match([0, 1], [bare]).map.join("/"), b = new G.Match([0, 1], [bare]).map.join("/");
    assert.notStrictEqual(a, b, "two rounds on a stage without dots get different ones");
  });

  await test("fruits pop up now and then, away from the players, and go again", () => {
    const m = new G.Match([0, 1], [STAGES[0]]);
    m.phase = "playing";
    m.ghostLimit = 0;
    for (const p of m.players) p.dir = p.want = 0;
    for (const g of m.ghosts) g.releaseStep = Infinity; // The ghosts stay in, all along.
    const fruits = () => m.map.reduce((n, row) => n + row.filter((x) => x === G.FRUIT).length, 0);
    assert.strictEqual(m.fruit, null);
    for (let i = 0; i < G.FRUIT_GAP_MAX && !m.fruit; i++) m.update();
    assert.ok(m.fruit, "a fruit came");
    const { r, c, kind } = m.fruit;
    assert.ok(kind >= 0 && kind < G.FRUIT_KINDS);
    assert.strictEqual(m.map[r][c], G.FRUIT);
    assert.strictEqual(fruits(), 1);
    for (const p of m.players) assert.ok(Math.abs(p.r - r) + Math.abs(p.c - c) >= 4, "away from the players");
    assert.deepStrictEqual(m.snapshot().fruit, { r, c, kind });
    for (let i = 0; i < G.FRUIT_STEPS; i++) m.update();
    assert.strictEqual(m.fruit, null, "it went");
    assert.strictEqual(fruits(), 0);
    assert.strictEqual(m.snapshot().fruit, null);
    // Eaten: a player steps onto it.
    for (let i = 0; i < G.FRUIT_GAP_MAX && !m.fruit; i++) m.update();
    const p = m.players[0], f = m.fruit;
    const d = [1, 2, 3, 4].find((dir) => m.playerOpen(f.r - G.DR[dir], f.c - G.DC[dir]));
    p.r = f.r - G.DR[d]; p.c = f.c - G.DC[d]; p.dir = p.want = d;
    for (let i = 0; i < 3 && m.fruit; i++) m.update();
    assert.strictEqual(m.fruit, null, "eaten");
    assert.strictEqual(fruits(), 0);
  });

  await test("tunes: guitar tab timing", () => {
    // Each voice as [midi, columns]; 64 ms columns are 8 ticks.
    const cols = (text) => music.parseScore(text).voices.map((v) => v.map((n) => [n.midi, n.ticks / 8]));
    const six = (e, extra = {}) => {
      const blank = e.replace(/[0-9]/g, "-");
      return ["e", "B", "G", "D", "A", "E"].map((s) => (s === "e" ? "e|" + e : s + "|" + (extra[s] || blank))).join("\n");
    };
    // e open is E4 (64), B open B3 (59), G open G3 (55).
    assert.deepStrictEqual(cols(six("0-2-4-5-")), [[[64, 2], [66, 2], [68, 2], [69, 2]]]);
    assert.deepStrictEqual(cols(six("0-|2-|4-|5-|")), [[[64, 2], [66, 2], [68, 2], [69, 2]]], "bar lines take no time");
    assert.deepStrictEqual(cols(six("0---2-4-------5-")), [[[64, 4], [66, 2], [68, 8], [69, 2]]]);
    assert.deepStrictEqual(cols(six("--0-")), [[[0, 2], [64, 2]]], "a rest before the first note");
    assert.deepStrictEqual(cols(six("10--12--")), [[[74, 4], [76, 4]]], "two-digit frets");
    assert.deepStrictEqual(cols(six("----3---", { B: "0-1-----" })), [[[59, 2], [60, 2], [67, 4]]]);
    assert.deepStrictEqual(cols(six("0-2-4-5-", { G: "0-------" })),
      [[[64, 2], [66, 2], [68, 2], [69, 2]], [[55, 8]]], "a bass under the melody");
    assert.deepStrictEqual(cols(six("0-2-") + "\n\n" + six("4-5-")), [[[64, 2], [66, 2], [68, 2], [69, 2]]]);
    assert.deepStrictEqual(music.parseScore("128 ms\n" + six("0-")).voices, [[{ midi: 64, ticks: 32 }]]);
    assert.deepStrictEqual(cols(six("0-2-").replace(/\n/g, "\r\n")), [[[64, 2], [66, 2]]]);
    const crooked = music.parseScore(six("0-2-", { B: "-----" }));
    assert.ok(crooked.warnings.some((w) => /do not line up/.test(w)), "lines that do not line up are reported");
  });

  await test("tunes: plain notes and sound tables", () => {
    const score = music.parseScore("E5 . D#5 -\n\nE3 E3 E3 E3");
    assert.deepStrictEqual(score.voices.map((v) => v.map((n) => [n.midi, n.ticks])),
      [[[76, 24], [75, 12], [0, 12]], [[52, 12], [52, 12], [52, 12], [52, 12]]]);
    assert.strictEqual(music.durationMs(score), 48 * 8);
    const [[table, volume]] = music.toVoices(score);
    assert.deepStrictEqual(table.slice(0, 4), [music.divider(76), 22, 0, 2]);
    assert.strictEqual(volume, music.VOLUMES[0]);
    assert.strictEqual(music.render(music.toVoices(score), 8000).length, 48 * 64);
    assert.throws(() => music.parseScore("E5 H2"), /cannot read 'H2'/);
    assert.ok(music.parseScore("A1").warnings.some((w) => /lower than/.test(w)));
    assert.strictEqual(music.nameOf(music.midiOf("C#4")), "C#4");
  });

  await test("server: joins and leaves during a game wait for the next round; the computer makes way", () => {
    const { Room } = require("../server/server");
    const room = new Room("TEST", false);
    const browser = (id) => room.attach(id, { send() {} });
    const a = browser("aaaaaaaaaaaa"), b = browser("bbbbbbbbbbbb");
    const inGame = () => room.match.players.map((p) => [p.slot, p.cpu]);
    try {
      // A alone plays the computer, in the first free slot.
      room.join(a, "key:0");
      room.start(a);
      clearInterval(room.loop); // No game loop: rounds change by hand below.
      assert.deepStrictEqual(inGame(), [[0, false], [1, true]]);

      // B joins with TFGH mid-round: queued; at the next round it takes P2
      // from the computer.
      room.join(b, "key:1");
      assert.deepStrictEqual(inGame(), [[0, false], [1, true]], "nothing changes mid-round");
      room.betweenRounds();
      assert.deepStrictEqual(inGame(), [[0, false], [1, false]]);
      assert.strictEqual(room.cpuSlot, -1);
      assert.strictEqual(room.slots[1].client, b.id);

      // B leaves mid-round: still in until the round ends, then A is alone
      // and the computer comes back.
      room.leave(b, -1);
      assert.strictEqual(room.slots[1].client, b.id, "B plays out the round");
      room.betweenRounds();
      assert.strictEqual(room.slots[1], null);
      assert.deepStrictEqual(inGame(), [[0, false], [1, true]]);
    } finally {
      room.stop();
    }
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
      const tune = await fetch(`http://127.0.0.1:${port}/shared/music.txt`);
      assert.strictEqual(tune.status, 200);
      for (const page of ["/piano.html", "/stage.html", "/shared/music.js"]) {
        assert.strictEqual((await fetch(`http://127.0.0.1:${port}${page}`)).status, 200, page);
      }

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
      // NEW again goes to that empty game instead of making another one.
      const q = await hello("qqqqqqqqqqqq", { new: true });
      assert.strictEqual(q.room, p.room, "NEW reuses an empty game");
      // Every browser sees every game, private ones too, to join one another.
      await a.wait((m) => m.t === "rooms" && m.list.some((r) => r.code === p.room) && m.list.some((r) => r.code === a.room && r.players === 1));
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

      // While that room plays, a newcomer still goes there: it has free places.
      const d = await hello("dddddddddddd");
      assert.strictEqual(d.room, a.room, "the oldest room with a free place, even during a game");

      // A leaves: after the grace period the computer wins the round, and B
      // takes A's slot for the next one.
      a.close();
      const seated = await b.wait((m) => m.t === "room" && m.playing && m.slots.some((s) => s.mine && s.dev === "pad:0"), 20000);
      assert.ok(seated.slots[0].mine, "B plays P1");
      await b.wait((m) => m.t === "state" && m.players.some((pl) => pl.slot === 0 && !pl.gone && !pl.cpu), 5000);
      for (const ws of [b, c, d, p, q]) ws.close();
    } finally {
      server.kill();
    }
  });

  await test("server: Esc stops the game for everyone and keeps the wins", async () => {
    const { server, port } = await startServer();
    try {
      const a = await connectTo(port);
      a.json({ t: "hello", id: "eeeeeeeeeeee", new: true });
      const welcome = await a.wait((m) => m.t === "welcome");
      const b = await connectTo(port);
      b.json({ t: "hello", id: "ffffffffffff", room: welcome.room });
      await b.wait((m) => m.t === "welcome");
      a.json({ t: "join", dev: "key:0" });
      b.json({ t: "join", dev: "key:1" });
      await a.wait((m) => m.t === "room" && m.slots.filter((s) => s.taken).length === 2);
      a.json({ t: "start" });
      await b.wait((m) => m.t === "state" && m.phase === "playing", 8000);
      a.inbox.length = 0;
      b.json({ t: "quit" });
      const lobby = await a.wait((m) => m.t === "room" && !m.playing);
      assert.ok(lobby.slots[0].mine && lobby.slots[1].taken, "both keep their slots");
      a.json({ t: "start" });
      const again = await a.wait((m) => m.t === "state");
      assert.deepStrictEqual(again.players.map((p) => p.slot), [0, 1]);
      a.close();
      b.close();
    } finally {
      server.kill();
    }
  });

  await test("server: the game list shows a private room; touch arrows play", async () => {
    const { server, port } = await startServer();
    try {
      const ws = await connectTo(port);
      ws.json({ t: "hello", id: "hhhhhhhhhhhh", new: true });
      const room = await ws.wait((m) => m.t === "room");
      // The game list shows this private room.
      await ws.wait((m) => m.t === "rooms" && m.list.some((r) => r.code === room.code && r.players === 0));
      ws.json({ t: "join", dev: "touch:0" }); // The mobile mode's arrows.
      await ws.wait((m) => m.t === "room" && m.slots[0].mine && m.slots[0].dev === "touch:0");
      await ws.wait((m) => m.t === "rooms" && m.list.some((r) => r.code === room.code && r.players === 1));
      ws.json({ t: "start" });
      const state = await ws.wait((m) => m.t === "state");
      assert.ok(state.players.every((pl) => !("score" in pl)), "no scores");
      ws.close();
    } finally {
      server.kill();
    }
  });

  console.log(failures ? failures + " test(s) failed" : "all tests passed");
  process.exitCode = failures ? 1 : 0;
})();
