// Metronome: tempo, time signature / tala beats, subdivisions, per-beat accents,
// several click sounds and a speed trainer.

import { ensureAudio, getCtx, createBus, retain, release, addTicker, queueVisual, lookahead, tone, noise } from "./engine.js";

export const SOUND_NAMES = {
  click: "Click",
  wood: "Wood block",
  beep: "Beep",
  hihat: "Hi-hat",
  cowbell: "Cowbell",
};

const group = (counts) => counts;

// level: 3 = strong (sam), 2 = medium (taali / group start), 1 = soft, 0 = muted
function accentsFor(beats, groups, plainLevel) {
  const a = new Array(beats).fill(groups ? 1 : plainLevel);
  if (groups) {
    let i = 0;
    groups.forEach((g, gi) => {
      a[i] = gi === 0 ? 3 : 2;
      i += g;
    });
  } else {
    a[0] = 3;
  }
  return a;
}

export const SIG_PRESETS = [
  { name: "2/4", beats: 2, note: 4 },
  { name: "3/4", beats: 3, note: 4 },
  { name: "4/4", beats: 4, note: 4 },
  { name: "5/4", beats: 5, note: 4, groups: group([3, 2]) },
  { name: "6/8", beats: 6, note: 8, groups: group([3, 3]) },
  { name: "7/8", beats: 7, note: 8, groups: group([2, 2, 3]) },
  { name: "9/8", beats: 9, note: 8, groups: group([3, 3, 3]) },
  { name: "12/8", beats: 12, note: 8, groups: group([3, 3, 3, 3]) },
].map((p) => ({ ...p, accents: accentsFor(p.beats, p.groups, 2) }));

function tala(name, beats, groups, taali, khali = []) {
  const a = new Array(beats).fill(1);
  taali.forEach((b) => (a[b - 1] = 2));
  a[0] = 3;
  return { name, beats, note: 4, groups, accents: a, khali };
}

export const TALA_PRESETS = [
  tala("Teentaal", 16, [4, 4, 4, 4], [5, 13], [9]),
  tala("Jhaptaal", 10, [2, 3, 2, 3], [3, 8], [6]),
  tala("Ektaal / Chautaal", 12, [2, 2, 2, 2, 2, 2], [5, 9, 11], [3, 7]),
  tala("Rupak", 7, [3, 2, 2], [4, 6]),
  tala("Dadra", 6, [3, 3], [], [4]),
  tala("Keherwa", 8, [4, 4], [], [5]),
  tala("Dhamar", 14, [5, 2, 3, 4], [6, 11], [8]),
];

export function tempoName(bpm) {
  if (bpm < 40) return "Grave";
  if (bpm < 60) return "Largo";
  if (bpm < 66) return "Larghetto";
  if (bpm < 76) return "Adagio";
  if (bpm < 108) return "Andante";
  if (bpm < 120) return "Moderato";
  if (bpm < 156) return "Allegro";
  if (bpm < 176) return "Vivace";
  if (bpm < 200) return "Presto";
  return "Prestissimo";
}

export { accentsFor };

export const cfg = {
  bpm: 100,
  beats: 4,
  note: 4,
  sub: 1,
  accents: [3, 2, 2, 2],
  groups: null,
  sound: "click",
  volume: 0.8,
  trainer: { on: false, step: 5, bars: 4, target: 160 },
};

let playing = false;
let bus = null;
let nextTime = 0;
let beat = 0;
let subIdx = 0;
let barsSince = 0;
let following = false; // true: clicks are driven by the tabla's matras
// While following: which matras carry a click. starts[k] is the matra where
// beat k begins; len is the taal length. Default = a click on every matra.
let grid = null;
const hooks = { onBeat() {}, onBpm() {}, onChange() {} };

export const Metronome = {
  hooks,
  cfg,
  get playing() {
    return playing;
  },
  get following() {
    return following;
  },
  setGrid(starts, len) {
    grid = starts ? { starts: [...starts], len } : null;
  },
  setVolume(v) {
    cfg.volume = v;
    if (bus) bus.setVolume(v);
  },
  // start({ follow: true, catchUp: [...] }) locks the metronome to the tabla:
  // one click per matra (sam strongest), tempo and phase taken from the tabla.
  start(opts = {}) {
    if (playing) return;
    const c = ensureAudio();
    retain();
    bus = createBus(cfg.volume, 0);
    nextTime = c.currentTime + 0.1;
    beat = 0;
    subIdx = 0;
    barsSince = 0;
    playing = true;
    following = !!opts.follow;
    if (following) (opts.catchUp || []).forEach((m) => followBeat(m.t, m.b, m.spb));
    hooks.onChange(true);
  },
  // Called by the tabla for every matra it schedules.
  follow(t, b, spb) {
    if (playing && following) followBeat(t, b, spb);
  },
  // The tabla has stopped: carry on alone, on the same grid.
  // time/beat: when the next click falls and which beat of the bar it is.
  detach(time, b) {
    if (!playing || !following) return;
    following = false;
    nextTime = Math.max(time, getCtx().currentTime + 0.02);
    beat = b % cfg.beats;
    subIdx = 0;
  },
  stop() {
    if (!playing) return;
    playing = false;
    following = false;
    if (bus) bus.close(0.03);
    bus = null;
    release();
    hooks.onChange(false);
  },
  toggle() {
    playing ? this.stop() : this.start();
  },
};

addTicker(() => {
  if (!playing || following) return;
  const c = getCtx();
  while (nextTime < c.currentTime + lookahead(0.2)) {
    schedule();
    advance();
  }
});

function followBeat(t, b, spb) {
  const starts = grid ? grid.starts : null;
  let idx = b % cfg.beats;
  let span = 1; // matras this beat lasts
  if (starts) {
    idx = starts.indexOf(b);
    if (idx < 0) return; // a matra between two clicks
    span = (idx + 1 < starts.length ? starts[idx + 1] : grid.len) - b;
  }
  for (let k = 0; k < cfg.sub; k++) {
    const isSub = k > 0;
    const tt = t + (k * span * spb) / cfg.sub;
    click(tt, isSub ? 1 : cfg.accents[idx] ?? 2, isSub);
    queueVisual(tt, () => hooks.onBeat(idx, k));
  }
  if (idx === cfg.beats - 1) {
    barsSince++;
    const tr = cfg.trainer;
    if (tr.on && barsSince >= tr.bars) {
      barsSince = 0;
      if (cfg.bpm < tr.target) {
        cfg.bpm = Math.min(tr.target, cfg.bpm + tr.step);
        hooks.onBpm(cfg.bpm);
      }
    }
  }
}

function schedule() {
  const isSub = subIdx > 0;
  const level = isSub ? 1 : cfg.accents[beat] ?? 2;
  click(nextTime, level, isSub);
  const b = beat;
  const s = subIdx;
  queueVisual(nextTime, () => hooks.onBeat(b, s));
}

function advance() {
  nextTime += 60 / cfg.bpm / cfg.sub;
  subIdx++;
  if (subIdx >= cfg.sub) {
    subIdx = 0;
    beat++;
    if (beat >= cfg.beats) {
      beat = 0;
      barsSince++;
      const tr = cfg.trainer;
      if (tr.on && barsSince >= tr.bars) {
        barsSince = 0;
        if (cfg.bpm < tr.target) {
          cfg.bpm = Math.min(tr.target, cfg.bpm + tr.step);
          hooks.onBpm(cfg.bpm);
        }
      }
    }
  }
}

const LEVEL_VOL = [0, 0.32, 0.62, 1];

function click(t, level, isSub) {
  if (level <= 0 || !bus) return;
  const out = bus.input;
  const v = LEVEL_VOL[level] * (isSub ? 0.5 : 1) * 0.9;
  const pitchUp = isSub ? 0.8 : [1, 1, 1.25, 1.6][level];
  switch (cfg.sound) {
    case "wood": {
      const f = 900 * pitchUp;
      tone(out, t, { f0: f, f1: f * 0.8, glide: 0.02, peak: 0.9 * v, dec: 0.05 });
      noise(out, t, { freq: f * 1.5, q: 3, peak: 0.5 * v, dec: 0.03 });
      break;
    }
    case "beep": {
      tone(out, t, { f0: 660 * pitchUp, peak: 0.6 * v, dec: 0.09 });
      break;
    }
    case "hihat": {
      noise(out, t, { freq: 7000, q: 0.7, peak: 0.8 * v, dec: level === 3 && !isSub ? 0.09 : 0.03, type: "highpass" });
      break;
    }
    case "cowbell": {
      const f = 560 * pitchUp;
      tone(out, t, { f0: f, peak: 0.45 * v, dec: 0.16, type: "square" });
      tone(out, t, { f0: f * 1.5, peak: 0.35 * v, dec: 0.12, type: "square" });
      break;
    }
    default: {
      const f = 1100 * pitchUp;
      tone(out, t, { f0: f, peak: 0.85 * v, dec: 0.035, type: "triangle" });
      noise(out, t, { freq: 3000, q: 1, peak: 0.25 * v, dec: 0.01 });
    }
  }
}
