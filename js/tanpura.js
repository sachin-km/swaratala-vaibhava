// Tanpura: plays recorded tanpura loops, one per Sa (C…B) and pattern
// (Sa-Pa / Sa-Ma). The recordings are courtesy of Spardha School of Music
// (https://www.spardhaschoolofmusic.com/tools/tanpura) – see audio/tanpura/spardha/CREDITS.md.

import { ensureAudio, getCtx, createBus, retain, release } from "./engine.js";

export const FIRST_STRING = {
  pa: { label: "Pa", dir: "sapa" },
  ma: { label: "Ma", dir: "sama" },
};

// File names for the 12 Sa pitches, in semitone order from C.
const FILES = ["c", "c_sharp", "d", "d_sharp", "e", "f", "f_sharp", "g", "g_sharp", "a", "a_sharp", "b"];
const urlFor = (first, note) => `audio/tanpura/spardha/${FIRST_STRING[first].dir}/${FILES[note]}.mp3`;

const FADE = 1.6; // seconds, crossfade when the key / pattern changes
const TARGET_RMS = 0.14; // loudness every loop is levelled to
const MAX_CACHED = 3; // decoded loops kept in memory (the Sa-Ma ones are long)

const state = { playing: false, ready: false, note: 0, cents: 0, first: "pa", volume: 0.6 };
const hooks = { onChange() {} };

let bus = null;
let session = 0;
let buildId = 0;
let switchTimer = null;
let cur = null; // currently playing loop {src, gain, key}
const cache = new Map(); // url -> Promise<{buf, gain}>

export const Tanpura = {
  hooks,
  get playing() {
    return state.playing;
  },
  get ready() {
    return state.ready;
  },
  get first() {
    return state.first;
  },
  setKey(note, cents = 0) {
    const changed = note !== state.note;
    state.note = ((Math.round(note) % 12) + 12) % 12;
    state.cents = cents;
    if (cur) cur.src.detune.setTargetAtTime(cents, getCtx().currentTime, 0.05);
    if (changed) scheduleSwitch();
  },
  setFirst(key) {
    if (!FIRST_STRING[key] || key === state.first) return;
    state.first = key;
    scheduleSwitch();
  },
  setVolume(v) {
    state.volume = v;
    if (bus) bus.setVolume(v);
  },
  start() {
    if (state.playing) return;
    ensureAudio();
    retain();
    bus = createBus(state.volume, 0.1);
    state.playing = true;
    state.ready = false;
    const id = ++session;
    hooks.onChange(true);
    switchTo(true)
      .then(() => {
        if (id === session && state.playing) {
          state.ready = true;
          hooks.onChange(true);
        }
      })
      .catch((e) => {
        console.error("Tanpura failed to start", e);
        if (id === session) Tanpura.stop();
      });
  },
  stop() {
    if (!state.playing) return;
    state.playing = false;
    state.ready = false;
    session++;
    buildId++;
    clearTimeout(switchTimer);
    const old = cur;
    cur = null;
    if (bus) bus.close(0.3);
    bus = null;
    if (old) {
      const c = getCtx();
      old.gain.gain.cancelScheduledValues(c.currentTime);
      old.gain.gain.setTargetAtTime(0, c.currentTime, 0.3);
      setTimeout(() => {
        try {
          old.src.stop();
        } catch (_) {}
      }, 2500);
    }
    release();
    hooks.onChange(false);
  },
  toggle() {
    state.playing ? this.stop() : this.start();
  },
  // exposed for tests / tooling
  _dev: { load },
};

/* ------------------------------------------------------------------ */
/* Loading                                                             */
/* ------------------------------------------------------------------ */

// Fetch + decode a loop (cached), and work out the gain that levels it.
function load(url) {
  let p = cache.get(url);
  if (!p) {
    const c = getCtx();
    p = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`Failed to load ${url}`);
        return res.arrayBuffer();
      })
      .then((ab) => new Promise((ok, fail) => c.decodeAudioData(ab, ok, fail)))
      .then((buf) => ({ buf, gain: levelGain(buf) }));
    p.catch(() => cache.delete(url));
    cache.set(url, p);
    // keep memory in check: drop the oldest loops that aren't playing
    for (const k of cache.keys()) {
      if (cache.size <= MAX_CACHED) break;
      if (k !== url && !(cur && cur.key === k)) cache.delete(k);
    }
  }
  return p;
}

function levelGain(buf) {
  const d = buf.getChannelData(0);
  const n = Math.min(d.length, Math.floor(buf.sampleRate * 20)); // first 20 s is plenty
  let sum = 0;
  for (let i = 0; i < n; i++) sum += d[i] * d[i];
  const rms = Math.sqrt(sum / Math.max(1, n)) || 1e-3;
  return Math.min(Math.max(TARGET_RMS / rms, 0.25), 4);
}

/* ------------------------------------------------------------------ */
/* Playback                                                            */
/* ------------------------------------------------------------------ */

function scheduleSwitch() {
  if (!state.playing || !state.ready) return;
  clearTimeout(switchTimer);
  switchTimer = setTimeout(() => switchTo(false).catch(console.error), 300);
}

async function switchTo(initial) {
  if (!state.playing) return;
  const url = urlFor(state.first, state.note);
  if (cur && cur.key === url) return;
  const id = ++buildId;
  const entry = await load(url);
  if (id !== buildId || !state.playing) return;

  const c = getCtx();
  const t = c.currentTime + 0.05;
  const fade = initial ? 0.8 : FADE;

  const src = c.createBufferSource();
  src.buffer = entry.buf;
  src.loop = true;
  src.detune.value = state.cents;
  const gain = c.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(entry.gain, t + fade);
  src.connect(gain);
  gain.connect(bus.input);
  src.start(t);

  if (cur) {
    const old = cur;
    old.gain.gain.cancelScheduledValues(t);
    old.gain.gain.setValueAtTime(old.gain.gain.value, t);
    old.gain.gain.linearRampToValueAtTime(0.0001, t + fade);
    setTimeout(() => {
      try {
        old.src.stop();
        old.gain.disconnect();
      } catch (_) {}
    }, (fade + 0.5) * 1000);
  }
  cur = { src, gain, key: url };
}
