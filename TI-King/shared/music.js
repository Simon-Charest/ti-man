// ********************************************************
// TI-King: tunes
// ********************************************************
//
// Reads shared/music.txt, the start tune, for the game (client.js) and for
// the piano page (piano.html), and turns tunes into sound the way the game
// plays it: square waves at the TMS9919's pitches, up to three voices.
//
// Two ways to write a tune:
//
// Guitar tab: one line per string, "e|--8--|", top to bottom e B G D A E in
// standard tuning; a number is a fret. Every character but "|" is one column
// of time, 64 ms unless a line such as "80 ms" says otherwise; a note lasts
// until the next note of its voice. Notes in the same column are separate
// voices, the highest first (up to 3, like the sound chip's tone channels).
// Tab blocks one after another carry the tune on.
//
// Plain notes: "E5 D#5 C#5", one per sixteenth (96 ms), "." holds the note
// before, "-" is a rest, and a blank line starts another voice.

"use strict";

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TIKingMusic = factory();
})(typeof self !== "undefined" ? self : this, () => {
  const TICK_MS = 8;                 // One tick of the sound tables.
  const CLOCK = 111861;              // Frequency = CLOCK / divider.
  const SIXTEENTH = 12;              // Ticks in a plain-notes step: 96 ms.
  const TAB_MS = 64;                 // A tab column, unless the tune says otherwise.
  const MAX_DIVIDER = 1023;          // The TMS9919's lowest note, about 109 Hz.
  const VOLUMES = [0.13, 0.09, 0.09];
  const NOTE_STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const TAB_LINE = /^\s*([A-Ga-g])[#b]?\s*\|/;
  const STRING_MIDI = { e: 64, B: 59, G: 55, D: 50, A: 45, E: 40 };
  const STANDARD_TUNING = [64, 59, 55, 50, 45, 40];

  // "C#4" -> 61; null for anything else.
  function midiOf(name) {
    const m = /^([A-G])(#?)(-?[0-9])$/.exec(String(name).toUpperCase());
    return m ? 12 * (Number(m[3]) + 1) + NOTE_STEPS[m[1]] + (m[2] ? 1 : 0) : null;
  }

  function nameOf(midi) {
    return NAMES[midi % 12] + (Math.floor(midi / 12) - 1);
  }

  function frequency(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function divider(midi) {
    return Math.round(CLOCK / frequency(midi));
  }

  // A score: voices of { midi, ticks } in order, midi 0 for a rest.
  function parseScore(text) {
    const lines = String(text).split(/\r?\n/);
    const score = lines.some((line) => TAB_LINE.test(line)) ? parseTab(lines) : parseNotes(text);
    for (const voice of score.voices) {
      if (voice.some((n) => n.midi && divider(n.midi) > MAX_DIVIDER)) {
        score.warnings.push("Notes below A2 are lower than the TI's sound chip can play.");
        break;
      }
    }
    return score;
  }

  function parseTab(lines) {
    let ms = TAB_MS;
    const warnings = [];
    const systems = [];
    let current = null;
    for (const line of lines) {
      const speed = /^\s*(\d+)\s*ms\b/i.exec(line);
      if (speed) ms = Math.min(500, Math.max(16, Number(speed[1])));
      const m = TAB_LINE.exec(line);
      if (!m) {
        current = null;
        continue;
      }
      if (!current || current.length === 6) systems.push((current = []));
      const raw = line.slice(line.indexOf("|")).replace(/\s+$/, "");
      current.push({ name: m[1], raw, body: raw.replace(/\|/g, "") });
    }
    const onsets = [];
    let offset = 0;
    systems.forEach((system, n) => {
      // Lines that do not line up shift every note after the difference.
      const bars = (raw) => [...raw].map((ch, i) => (ch === "|" ? i : -1)).filter((i) => i >= 0).join();
      const lengths = system.map((l) => l.body.length);
      if (new Set(lengths).size > 1 || new Set(system.map((l) => bars(l.raw))).size > 1) {
        warnings.push("Tab block " + (n + 1) + ": the string lines do not line up (" +
          system.map((l, i) => l.name + " " + lengths[i] + " columns").join(", ") +
          "); the timing after that point shifts.");
      }
      let width = 0;
      system.forEach(({ name, body }, i) => {
        const base = system.length === 6 ? STANDARD_TUNING[i] : STRING_MIDI[name];
        if (base === undefined) throw new Error("unknown string '" + name + "'");
        for (let c = 0; c < body.length; c++) {
          if (!/[0-9]/.test(body[c])) continue;
          let fret = body[c];
          if (/[0-9]/.test(body[c + 1] || "")) fret += body[++c];
          onsets.push({ col: offset + c - (fret.length - 1), midi: base + Number(fret) });
        }
        width = Math.max(width, body.length);
      });
      offset += width;
    });
    if (!onsets.length) throw new Error("no notes in the tab");
    const total = offset;
    const ticksPerColumn = Math.max(1, Math.round(ms / TICK_MS));
    // Same column: the highest note goes to the first voice.
    const byColumn = new Map();
    for (const o of onsets) {
      if (!byColumn.has(o.col)) byColumn.set(o.col, []);
      byColumn.get(o.col).push(o.midi);
    }
    const voices = [[], [], []];
    for (const [col, notes] of [...byColumn].sort((x, y) => x[0] - y[0])) {
      if (notes.length > 3) warnings.push("More than 3 notes at once: only the 3 highest play.");
      notes.sort((x, y) => y - x).slice(0, 3).forEach((midi, k) => voices[k].push({ col, midi }));
    }
    return {
      warnings: [...new Set(warnings)],
      voices: voices.filter((v) => v.length).map((notes) => {
        const out = [];
        if (notes[0].col > 0) out.push({ midi: 0, ticks: notes[0].col * ticksPerColumn });
        notes.forEach((n, i) => {
          const end = i + 1 < notes.length ? notes[i + 1].col : total;
          out.push({ midi: n.midi, ticks: (end - n.col) * ticksPerColumn });
        });
        return out;
      }),
    };
  }

  function parseNotes(text) {
    const voices = [];
    for (const block of String(text).split(/\r?\n[ \t]*\r?\n/)) {
      const notes = [];
      for (const raw of block.trim().split(/\s+/).filter(Boolean)) {
        const step = raw.toUpperCase();
        if (step === "." && notes.length) notes[notes.length - 1].ticks += SIXTEENTH;
        else if (step === "-" || step === ".") notes.push({ midi: 0, ticks: SIXTEENTH });
        else if (/^[A-G]#?[0-9]$/.test(step)) notes.push({ midi: midiOf(step), ticks: SIXTEENTH });
        else throw new Error("cannot read '" + raw + "'");
      }
      if (notes.length) voices.push(notes);
    }
    if (!voices.length) throw new Error("no notes");
    const warnings = voices.length > 3 ? ["More than 3 voices: only the first 3 play."] : [];
    return { voices: voices.slice(0, 3), warnings };
  }

  // A voice as the game's sound table: (divider, ticks) pairs, 0 for silence,
  // each note cut 2 ticks short so repeated notes stay apart.
  function toTable(voice) {
    const table = [];
    for (const { midi, ticks } of voice) {
      if (!midi || ticks <= 2) table.push(0, ticks);
      else table.push(divider(midi), ticks - 2, 0, 2);
    }
    return table;
  }

  // The voices with their volumes, as the game's sound player takes them.
  function toVoices(score) {
    return score.voices.map((voice, i) => [toTable(voice), VOLUMES[i]]);
  }

  // Plain notes with lengths, "G5:2 D5 -:2", one length unit a sixteenth.
  function notesVoice(text) {
    const voice = [];
    for (const word of text.trim().split(/\s+/)) {
      const [name, length = "1"] = word.split(":");
      voice.push({ midi: name === "-" ? 0 : midiOf(name), ticks: Number(length) * SIXTEENTH });
    }
    return toTable(voice);
  }

  function durationMs(score) {
    return Math.max(0, ...score.voices.map((v) => v.reduce((t, n) => t + n.ticks, 0))) * TICK_MS;
  }

  // Square waves added together, at this sample rate. speed below 1 plays
  // slower (0.25 is a quarter of the speed), above 1 faster; the pitch stays.
  function render(voices, rate, speed = 1) {
    const perTick = Math.max(1, Math.round(rate * TICK_MS / 1000 / speed));
    const parts = voices.map(([table, volume]) => {
      let length = 0;
      for (let i = 1; i < table.length; i += 2) length += table[i] * perTick;
      const data = new Float32Array(length);
      let phase = 0, at = 0;
      for (let i = 0; i < table.length; i += 2) {
        const freq = table[i] ? CLOCK / table[i] : 0;
        for (let n = table[i + 1] * perTick; n > 0; n--, at++) {
          if (!freq) continue;
          data[at] = phase < 0.5 ? volume : -volume;
          phase += freq / rate;
          if (phase >= 1) phase -= 1;
        }
      }
      return data;
    });
    const out = new Float32Array(Math.max(1, ...parts.map((p) => p.length)));
    for (const part of parts) for (let i = 0; i < part.length; i++) out[i] += part[i];
    return out;
  }

  return {
    TICK_MS, CLOCK, SIXTEENTH, MAX_DIVIDER, VOLUMES,
    midiOf, nameOf, frequency, divider,
    parseScore, toTable, toVoices, notesVoice, durationMs, render,
  };
});
