// Tabla: synthesised dayan/bayan strokes playing a theka (the basic pattern of a
// taal) at the tempo you set, in matras per minute.

import { ensureAudio, getCtx, createBus, retain, release, addTicker, queueVisual, lookahead, tone, noise } from "./engine.js";

// Bols → the strokes that are played for one matra. Several strokes in one
// matra are spread evenly across it (e.g. "DhaGe" = two half-matras).
const BOLS = {
  Dha: ["dha"],
  Dhin: ["dhin"],
  Dhi: ["dhi"],
  Tin: ["tin"],
  Din: ["tin"],
  Tu: ["tin"],
  Na: ["na"],
  Ta: ["ta"],
  Ti: ["ti"],
  Ka: ["ka"],
  Kat: ["ka"],
  Ge: ["ge"],
  Kit: ["kit"],
  Tit: ["ti"],
  Kata: ["ka", "ta"],
  Gadi: ["ge", "ta"],
  Gena: ["ge", "na"],
  DhaGe: ["dha", "ge"],
  TiRaKiTa: ["ti", "ti", "ka", "ta"],
};

// groups: matras per vibhag (section); marks: X = sam, 0 = khali, 2/3/4 = taali.
function makeTaal(id, name, groups, marks, bols, blurb) {
  let i = 0;
  const vibhags = groups.map((n, v) => ({
    mark: marks[v],
    beats: Array.from({ length: n }, () => i++),
  }));
  return {
    id,
    name,
    blurb,
    vibhags,
    theka: bols.split(" ").map((b) => ({ bol: b, s: BOLS[b] })),
  };
}

export const THEKAS = [
  makeTaal("keherwa", "Keherwa", [4, 4], ["X", "0"], "Dha Ge Na Ti Na Ka Dhin Na", "8 matras"),
  makeTaal("dadra", "Dadra", [3, 3], ["X", "0"], "Dha Dhin Na Na Tin Na", "6 matras"),
  makeTaal("teental", "Teentaal", [4, 4, 4, 4], ["X", "2", "0", "3"],
    "Dha Dhin Dhin Dha Dha Dhin Dhin Dha Dha Tin Tin Ta Ta Dhin Dhin Dha", "16 matras"),
  makeTaal("jhaptal", "Jhaptaal", [2, 3, 2, 3], ["X", "2", "0", "3"],
    "Dhi Na Dhi Dhi Na Ti Na Dhi Dhi Na", "10 matras"),
  makeTaal("rupak", "Rupak", [3, 2, 2], ["0", "2", "3"], "Tin Tin Na Dhi Na Dhi Na", "7 matras"),
  makeTaal("ektal", "Ektaal", [2, 2, 2, 2, 2, 2], ["X", "0", "2", "0", "3", "4"],
    "Dhin Dhin DhaGe TiRaKiTa Tu Na Kat Ta DhaGe TiRaKiTa Dhin Na", "12 matras"),
  makeTaal("chautal", "Chautal", [2, 2, 2, 2, 2, 2], ["X", "0", "2", "0", "3", "4"],
    "Dha Dha Din Ta Kit Dha Din Ta Tit Kata Gadi Gena", "12 matras"),
];

export const thekaById = (id) => THEKAS.find((t) => t.id === id) || THEKAS[0];

const GAIN = 0.75; // headroom so tabla + tanpura + metronome mix cleanly
const state = { playing: false, bpm: 80, volume: 0.85, lowSa: 130.81, taal: THEKAS[0] };
let bus = null;
let nextTime = 0;
let beat = 0;
const hooks = { onBeat() {}, onMatra() {}, onChange() {} };
const recent = []; // matras scheduled lately {t, b, spb}, so a follower can catch up

export const Tabla = {
  hooks,
  get playing() {
    return state.playing;
  },
  get bpm() {
    return state.bpm;
  },
  get taal() {
    return state.taal;
  },
  setBpm(b) {
    state.bpm = b;
  },
  // Switch theka; while playing, the new pattern starts from sam on the next matra.
  setTaal(id) {
    const t = thekaById(id);
    if (t === state.taal) return;
    state.taal = t;
    beat = 0;
  },
  setTonic(lowSa) {
    state.lowSa = lowSa;
  },
  // The next matra that has not been scheduled yet (a follower continues from here).
  clock() {
    return { time: nextTime, beat, spb: 60 / state.bpm };
  },
  // Matras already scheduled but not yet sounded.
  upcoming() {
    const now = getCtx().currentTime;
    return recent.filter((m) => m.t > now + 0.005);
  },
  setVolume(v) {
    state.volume = v;
    if (bus) bus.setVolume(v * GAIN);
  },
  start() {
    if (state.playing) return;
    const c = ensureAudio();
    retain();
    bus = createBus(state.volume * GAIN, 0.14);
    nextTime = c.currentTime + 0.1;
    beat = 0;
    recent.length = 0;
    state.playing = true;
    hooks.onChange(true);
  },
  stop() {
    if (!state.playing) return;
    state.playing = false;
    if (bus) bus.close(0.06);
    bus = null;
    release();
    hooks.onChange(false);
  },
  toggle() {
    state.playing ? this.stop() : this.start();
  },
};

addTicker(() => {
  if (!state.playing) return;
  const c = getCtx();
  while (nextTime < c.currentTime + lookahead(0.3)) {
    const b = beat;
    const t = nextTime;
    const spb = 60 / state.bpm;
    playBeat(b, t);
    recent.push({ t, b, spb });
    if (recent.length > 16) recent.shift();
    hooks.onMatra(t, b, spb);
    queueVisual(t, () => hooks.onBeat(b));
    nextTime += spb;
    beat = (beat + 1) % state.taal.theka.length;
  }
});

function pitches() {
  let f = state.lowSa * 2; // dayan tuned to Sa, kept in a comfortable 185–370 Hz range
  while (f < 185) f *= 2;
  while (f >= 370) f /= 2;
  return { f, fb: f * 0.5 };
}

function playBeat(i, t) {
  const spb = 60 / state.bpm;
  const { s } = state.taal.theka[i];
  const sam = i === 0;
  s.forEach((stroke, k) => {
    const vel = (sam ? 1 : 0.85) * (k > 0 ? 0.8 : 1);
    voice(stroke, t + (k * spb) / s.length, vel);
  });
}

function voice(name, t, v) {
  const { f, fb } = pitches();
  const out = bus.input;
  switch (name) {
    case "dha":
      dayanNa(out, t, f, v);
      bayanGe(out, t, fb, v);
      break;
    case "tin":
      dayanTin(out, t, f, v);
      break;
    case "dhin": // open treble + bass
      dayanTin(out, t, f, v * 0.9);
      bayanGe(out, t, fb, v * 0.9);
      break;
    case "dhi": // dry treble + bass
      dayanTi(out, t, f, v);
      bayanGe(out, t, fb, v * 0.85);
      break;
    case "ta":
      dayanNa(out, t, f, v * 0.9);
      break;
    case "na":
      dayanNa(out, t, f * 1.0, v);
      break;
    case "kit":
      bayanKa(out, t, fb, v * 0.9);
      dayanTi(out, t + 0.012, f, v * 0.9);
      break;
    case "ti":
      dayanTi(out, t, f, v);
      break;
    case "ka":
      bayanKa(out, t, fb, v);
      break;
    case "ge":
      bayanGe(out, t, fb, v);
      break;
  }
}

// Dayan "Na": sharp rim stroke, ringing harmonics 1:2:3
function dayanNa(out, t, f, v) {
  tone(out, t, { f0: f * 1.05, f1: f, glide: 0.03, peak: 0.55 * v, dec: 0.34 });
  tone(out, t, { f0: f * 2.1, f1: f * 2, glide: 0.03, peak: 0.28 * v, dec: 0.2 });
  tone(out, t, { f0: f * 3.15, f1: f * 3, glide: 0.03, peak: 0.18 * v, dec: 0.12 });
  noise(out, t, { freq: 4000, q: 0.8, peak: 0.3 * v, dec: 0.016 });
}

// Dayan "Tin": open, singing fundamental
function dayanTin(out, t, f, v) {
  tone(out, t, { f0: f, peak: 0.6 * v, dec: 0.75 });
  tone(out, t, { f0: f * 2, peak: 0.18 * v, dec: 0.36 });
  tone(out, t, { f0: f * 3, peak: 0.06 * v, dec: 0.18 });
  noise(out, t, { freq: 2500, q: 0.8, peak: 0.12 * v, dec: 0.012 });
}

// Dayan "Ti"/"Te": muted, dry
function dayanTi(out, t, f, v) {
  tone(out, t, { f0: f * 1.02, peak: 0.32 * v, dec: 0.055 });
  noise(out, t, { freq: 2200, q: 1.5, peak: 0.3 * v, dec: 0.04 });
}

// Bayan "Ge": bass with upward pitch glide from the heel of the palm
function bayanGe(out, t, fb, v) {
  tone(out, t, { f0: fb * 0.85, f1: fb * 1.25, glide: 0.22, peak: 0.95 * v, dec: 0.55 });
  tone(out, t, { f0: fb * 1.7, f1: fb * 2.5, glide: 0.22, peak: 0.14 * v, dec: 0.2 });
  noise(out, t, { freq: 260, q: 0.7, peak: 0.45 * v, dec: 0.04, type: "lowpass" });
}

// Bayan "Ka"/"Ke": flat, muted slap
function bayanKa(out, t, fb, v) {
  noise(out, t, { freq: 800, q: 1, peak: 0.5 * v, dec: 0.065 });
  tone(out, t, { f0: fb * 1.4, peak: 0.28 * v, dec: 0.045 });
}
