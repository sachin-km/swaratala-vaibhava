import * as engine from "./engine.js";
import { Tanpura, FIRST_STRING } from "./tanpura.js";
import { Tabla, THEKAS, thekaById } from "./tabla.js";
import { Metronome, cfg as met, SIG_PRESETS, TALA_PRESETS, SOUND_NAMES, tempoName, accentsFor } from "./metronome.js";
import { applyI18n, setLang, getLang, onLangChange } from "./i18n.js";

const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/* ------------------------------------------------------------------ */
/* State (persisted)                                                   */
/* ------------------------------------------------------------------ */

const NOTES = [
  ["C"],
  ["C#"],
  ["D"],
  ["D#"],
  ["E"],
  ["F"],
  ["F#"],
  ["G"],
  ["G#"],
  ["A"],
  ["A#"],
  ["B"],
];
const C2 = 65.4064; // low-Sa string of a C tanpura (its Sa strings are C3)

const KEY = "surtaalvaibhav:v1";
const defaults = {
  note: 0,
  tab: "tanpura",
  cents: 0,
  first: "pa",
  tanpuraVol: 0.6,
  tablaBpm: 120, // matras per minute
  tempoV: 3,
  taal: "keherwa",
  sync: true,
  syncV: 2,
  syncEvery: 2, // metronome click every N matras while in step (0 = once per vibhag): 2 matras = 1 quarter note
  everyV: 2,
  tablaVol: 0.85,
  master: 0.9,
  background: true,
  wake: false,
  met: {
    bpm: 100,
    beats: 4,
    note: 4,
    sub: 1,
    accents: [3, 2, 2, 2],
    groups: null,
    sound: "click",
    volume: 0.8,
    trainer: { on: false, step: 5, bars: 4, target: 160 },
  },
};

let S = structuredClone(defaults);
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || "null");
  if (saved) {
    // "Keep in step" is on by default. Older saves may hold an accidental "off", so only
    // trust a saved value that was written by this version (syncV 2).
    if (saved.syncV !== 2) delete saved.sync;
    // The default tempo moved from 80 to 120 matras/min: replace a saved 80 (the old default),
    // but keep any tempo the user actually chose.
    // Same for the first-run tempo: a saved value from before this version is dropped once.
    if (saved.tempoV !== 3) delete saved.tablaBpm;
    // Default click grid is now every 2 matras (a quarter note), so the metronome doesn't crowd the tabla.
    if (saved.everyV !== 2) delete saved.syncEvery;
    S = { ...S, ...saved, met: { ...S.met, ...(saved.met || {}), trainer: { ...S.met.trainer, ...(saved.met?.trainer || {}) } } };
  }
  // The speed trainer always starts switched off; the user opts in each session.
  S.met.trainer.on = false;
} catch (_) {}

function save() {
  S.met = {
    bpm: met.bpm,
    beats: met.beats,
    note: met.note,
    sub: met.sub,
    accents: met.accents,
    groups: met.groups,
    sound: met.sound,
    volume: met.volume,
    trainer: { ...met.trainer, on: false }, // never persist the on/off switch
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(S));
  } catch (_) {}
}

if (!FIRST_STRING[S.first]) S.first = "pa";
Object.assign(met, S.met);
if (!Array.isArray(met.accents) || met.accents.length !== met.beats) {
  met.accents = accentsFor(met.beats, met.groups, 2);
}

/* ------------------------------------------------------------------ */
/* Icons                                                               */
/* ------------------------------------------------------------------ */

const PLAY = '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>';
const STOP = '<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';

/* ------------------------------------------------------------------ */
/* Tonic                                                               */
/* ------------------------------------------------------------------ */

function lowSa() {
  return C2 * Math.pow(2, (S.note + S.cents / 100) / 12);
}

function buildNotes() {
  const grid = $("noteGrid");
  NOTES.forEach(([name], i) => {
    const b = document.createElement("button");
    b.className = "tp-note-btn";
    b.setAttribute("role", "radio");
    b.textContent = name;
    b.addEventListener("click", () => {
      S.note = i;
      applyTonic();
    });
    grid.appendChild(b);
  });
}

function applyTonic() {
  const f = lowSa();
  Tanpura.setKey(S.note, S.cents);
  Tabla.setTonic(f);
  [...$("noteGrid").children].forEach((el, i) => {
    el.classList.toggle("on", i === S.note);
    el.setAttribute("aria-checked", i === S.note);
  });
  $("cents").value = S.cents;
  $("centsOut").textContent = (S.cents > 0 ? "+" : "") + S.cents + "¢";
  $("freqInfo").textContent = `${NOTES[S.note][0]} · Sa ${(f * 2).toFixed(1)} Hz`;
  $("tablaSa").textContent = "Sa = " + NOTES[S.note][0];
  updateMediaSession();
  save();
}

$("cents").addEventListener("input", (e) => {
  S.cents = +e.target.value;
  applyTonic();
});

/* ------------------------------------------------------------------ */
/* Tabs (Tanpura | Metronome)                                          */
/* ------------------------------------------------------------------ */

const TABS = ["tanpura", "metronome", "tabla"];
if (!TABS.includes(S.tab)) S.tab = "tanpura";

function showTab(name, persist = true) {
  S.tab = name;
  document.body.dataset.theme = name;
  for (const t of TABS) {
    const on = t === name;
    $("panel-" + t).hidden = !on;
    $("tab-" + t).setAttribute("aria-selected", on);
    $("tab-" + t).tabIndex = on ? 0 : -1;
  }
  if (persist) {
    window.scrollTo({ top: 0 });
    save();
  }
}
$("tabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tab]");
  if (b) showTab(b.dataset.tab);
});
$("tabs").addEventListener("keydown", (e) => {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  const i = TABS.indexOf(S.tab);
  const n = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
  showTab(n);
  $("tab-" + n).focus();
});

/* ------------------------------------------------------------------ */
/* Tanpura UI                                                          */
/* ------------------------------------------------------------------ */

function applyTanpura() {
  Tanpura.setFirst(S.first);
  Tanpura.setVolume(S.tanpuraVol);
  [...$("patternSeg").children].forEach((el) => el.classList.toggle("on", el.dataset.v === S.first));
  $("tanpuraVol").value = S.tanpuraVol;
  $("tanpuraVolOut").textContent = Math.round(S.tanpuraVol * 100) + "%";
  updateMediaSession();
  save();
}
$("patternSeg").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  S.first = b.dataset.v;
  applyTanpura();
});
$("tanpuraVol").addEventListener("input", (e) => {
  S.tanpuraVol = +e.target.value;
  applyTanpura();
});
$("tanpuraBtn").addEventListener("click", () => Tanpura.toggle());
Tanpura.hooks.onChange = refresh;

/* ------------------------------------------------------------------ */
/* Tabla UI                                                            */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Tabla <-> metronome sync                                            */
/* ------------------------------------------------------------------ */

// When both play (and sync is on) the metronome is driven by the tabla's own
// matra clock, so every click lands exactly on a matra, sam gets the strong
// click, and a tempo change in either place moves both.
function isSynced() {
  return S.sync && Tabla.playing && Metronome.playing && Metronome.following;
}

// Which matras carry a metronome click while in step with the tabla.
function gridStarts(starts) {
  const t = thekaById(S.taal);
  const len = t.theka.length;
  if (S.syncEvery === 0) return t.vibhags.map((v) => v.beats[0]);
  const n = len % S.syncEvery === 0 ? S.syncEvery : 1;
  return Array.from({ length: len / n }, (_, i) => i * n);
}

// The step between clicks if it is the same everywhere, else 0.
function uniformStep(starts, len) {
  const n = (starts[1] ?? len) - starts[0];
  return starts.every((s, i) => (starts[i + 1] ?? len) - s === n) ? n : 0;
}

// Give the metronome the taal's shape: one beat per click, sam strongest.
// (The caller runs applyMet() afterwards.)
function adoptTaal(starts = gridStarts()) {
  const t = thekaById(S.taal);
  const vibStart = new Map(t.vibhags.map((v) => [v.beats[0], v.mark === "0" ? 1 : 2]));
  met.beats = starts.length;
  met.note = 4;
  met.accents = starts.map((s, i) => (i === 0 ? 3 : vibStart.get(s) ?? 1));
  met.groups = t.vibhags.map((v) => starts.filter((s) => v.beats.includes(s)).length).filter((n) => n > 0);
  Metronome.setGrid(starts, t.theka.length);
}

// The tabla has stopped (or sync was switched off): the metronome carries on
// alone, one click per beat, on the same pulse.
function detachMetronome() {
  if (!Metronome.following) return;
  const t = thekaById(S.taal);
  const len = t.theka.length;
  const ck = Tabla.clock(); // the next matra that has not been scheduled
  const starts = gridStarts();
  const n = uniformStep(starts, len);
  let time = ck.time;
  let idx = ck.beat;
  if (n) {
    met.bpm = S.tablaBpm / n;
    const next = Math.ceil(ck.beat / n) * n;
    time = ck.time + (next - ck.beat) * ck.spb;
    idx = (next / n) % (len / n);
  } else {
    adoptTaal(Array.from({ length: len }, (_, i) => i)); // uneven beats: one click per matra
  }
  Metronome.detach(time, idx);
  Metronome.setGrid(null);
  applyMet();
}

function setSyncEvery(v) {
  S.syncEvery = v;
  buildSyncChips();
  if (Metronome.following) {
    adoptTaal();
    applyMet();
  }
  refresh();
  save();
}

function divisors(n) {
  const d = [];
  for (let i = 1; i <= n; i++) if (n % i === 0) d.push(i);
  return d;
}

function buildSyncChips() {
  const t = thekaById(S.taal);
  const len = t.theka.length;
  const sizes = t.vibhags.map((v) => v.beats.length);
  const even = sizes.every((x) => x === sizes[0]);
  if (S.syncEvery === 0 && even) S.syncEvery = sizes[0];
  // The preference stays as chosen; a taal it doesn't divide (7 matras, say) just uses every matra.
  const eff = S.syncEvery && len % S.syncEvery ? 1 : S.syncEvery;
  const box = $("syncEvery");
  box.innerHTML = "";
  const add = (label, v) => {
    const b = document.createElement("button");
    b.className = "chip" + (eff === v ? " on" : "");
    b.textContent = label;
    b.dataset.v = v;
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", eff === v);
    box.appendChild(b);
  };
  divisors(len).forEach((n) => add(n === 1 ? "Every matra" : n === len ? "Once a cycle" : `Every ${n}`, n));
  if (!even) add("Each vibhag", 0);
  const n = eff || 0;
  $("syncEveryInfo").textContent = n
    ? `${len / n} click${len / n > 1 ? "s" : ""} per cycle of ${len} matras`
    : `${t.vibhags.length} clicks per cycle, one at the start of each vibhag (${sizes.join(" + ")})`;
}
$("syncEvery").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b) setSyncEvery(+b.dataset.v);
});

// Beats chosen on the Metronome tab while in step: "4 beats" over an
// 8-matra taal means a click every 2 matras.
function setBeatsInStep(beats) {
  const len = thekaById(S.taal).theka.length;
  if (beats && len % beats === 0) setSyncEvery(len / beats);
  else applyMet();
}

function updateBeatOptions() {
  const len = thekaById(S.taal).theka.length;
  [...$("metBeats").options].forEach((o) => (o.disabled = Metronome.following && len % +o.value !== 0));
}

function startMetronome() {
  if (S.sync && Tabla.playing) {
    met.bpm = S.tablaBpm;
    adoptTaal();
    applyMet();
    Metronome.start({ follow: true, catchUp: Tabla.upcoming() });
  } else {
    Metronome.start();
  }
}

function startTabla() {
  if (S.sync && Metronome.playing && !Metronome.following) {
    // the metronome was already running: it sets the tempo, then follows the tabla
    // metronome tempo is per click; the tabla counts matras
    const len = thekaById(S.taal).theka.length;
    S.tablaBpm = met.bpm * (uniformStep(gridStarts(), len) || 1);
    applyTabla();
    Metronome.stop();
    Tabla.start();
    startMetronome();
  } else {
    Tabla.start();
  }
}

let cells = [];
function buildTheka() {
  const taal = thekaById(S.taal);
  buildSyncChips();
  const grid = $("thekaGrid");
  grid.innerHTML = "";
  cells = [];
  taal.vibhags.forEach((v) => {
    const wrap = document.createElement("div");
    wrap.className = "vib" + (v.mark === "0" ? " khali" : "") + (v.mark === "X" ? " sam" : "");
    wrap.innerHTML = `<div class="mark">${v.mark}</div><div class="cells"></div>`;
    const holder = wrap.querySelector(".cells");
    v.beats.forEach((bi) => {
      const c = document.createElement("div");
      const bol = taal.theka[bi].bol;
      c.className = "cell" + (bol.length > 4 ? " long" : "");
      c.innerHTML = `<small>${bi + 1}</small><b>${bol}</b>`;
      holder.appendChild(c);
      cells[bi] = c;
    });
    grid.appendChild(wrap);
  });
}

function buildTaalPicker() {
  const box = $("taalPicker");
  THEKAS.forEach((t) => {
    const b = document.createElement("button");
    b.className = "chip";
    b.dataset.id = t.id;
    b.setAttribute("role", "radio");
    b.textContent = t.name;
    b.addEventListener("click", () => {
      S.taal = t.id;
      applyTabla(true);
    });
    box.appendChild(b);
  });
  const lp = $("layaPresets");
  [
    ["Vilambit", 60],
    ["Madhya", 100],
    ["Drut", 160],
  ].forEach(([name, bpm]) => {
    const b = document.createElement("button");
    b.className = "chip";
    b.textContent = `${name} · ${bpm}`;
    b.addEventListener("click", () => {
      S.tablaBpm = bpm;
      applyTabla();
    });
    lp.appendChild(b);
  });
}

function layaName(b) {
  if (b < 50) return "Ati-vilambit";
  if (b < 80) return "Vilambit";
  if (b < 130) return "Madhya";
  if (b < 180) return "Drut";
  return "Ati-drut";
}

function applyTabla(rebuild = false) {
  if (!THEKAS.some((t) => t.id === S.taal)) S.taal = "keherwa";
  S.tablaBpm = clamp(Math.round(S.tablaBpm), 30, 250);
  Tabla.setTaal(S.taal);
  Tabla.setBpm(S.tablaBpm);
  Tabla.setVolume(S.tablaVol);
  const taal = thekaById(S.taal);
  [...$("taalPicker").children].forEach((el) => {
    const on = el.dataset.id === S.taal;
    el.classList.toggle("on", on);
    el.setAttribute("aria-checked", on);
  });
  $("taalInfo").textContent = `${taal.blurb} · ${taal.theka.map((t) => t.bol).join(" ")}`;
  if (rebuild) buildTheka();
  $("tablaBpm").value = S.tablaBpm;
  $("tablaBpmNum").textContent = S.tablaBpm;
  $("layaName").textContent = layaName(S.tablaBpm);
  $("tablaVol").value = S.tablaVol;
  $("tablaVolOut").textContent = Math.round(S.tablaVol * 100) + "%";
  $("tablaSa").textContent = "Sa = " + NOTES[S.note][0];
  $("syncToggle").checked = S.sync;
  if (isSynced()) {
    if (rebuild) adoptTaal();
    if (rebuild || met.bpm !== S.tablaBpm) {
      met.bpm = S.tablaBpm;
      applyMet(rebuild);
    }
  }
  updateMediaSession();
  save();
}
$("syncToggle").addEventListener("change", (e) => {
  S.sync = e.target.checked;
  save();
  if (S.sync && Tabla.playing && Metronome.playing && !Metronome.following) {
    // join the two now: the tabla (already running) sets the tempo
    Metronome.stop();
    startMetronome();
  } else if (!S.sync && Metronome.following) {
    detachMetronome();
    refresh();
  }
});
$("tablaBpm").addEventListener("input", (e) => {
  S.tablaBpm = +e.target.value;
  applyTabla();
});
$("panel-tabla").querySelectorAll("[data-tstep]").forEach((b) =>
  b.addEventListener("click", () => {
    S.tablaBpm += +b.dataset.tstep;
    applyTabla();
  })
);
$("tablaVol").addEventListener("input", (e) => {
  S.tablaVol = +e.target.value;
  applyTabla();
});
let tTaps = [];
$("tablaTap").addEventListener("click", () => {
  const now = performance.now();
  if (tTaps.length && now - tTaps[tTaps.length - 1] > 2000) tTaps = [];
  tTaps.push(now);
  tTaps = tTaps.slice(-6);
  if (tTaps.length >= 2) {
    S.tablaBpm = 60000 / ((tTaps[tTaps.length - 1] - tTaps[0]) / (tTaps.length - 1));
    applyTabla();
  }
});
$("tablaBtn").addEventListener("click", () => (Tabla.playing ? Tabla.stop() : startTabla()));
Tabla.hooks.onBeat = (b) => {
  cells.forEach((c, i) => c.classList.toggle("active", i === b));
};
Tabla.hooks.onMatra = (t, b, spb) => Metronome.follow(t, b, spb);
Tabla.hooks.onChange = (on) => {
  if (!on) detachMetronome();
  if (!on) setTimeout(() => !Tabla.playing && cells.forEach((c) => c.classList.remove("active")), 150);
  refresh();
};

/* ------------------------------------------------------------------ */
/* Metronome UI                                                        */
/* ------------------------------------------------------------------ */

function buildMetControls() {
  const beats = $("metBeats");
  for (let i = 1; i <= 24; i++) beats.add(new Option(i, i));
  const snd = $("metSound");
  Object.entries(SOUND_NAMES).forEach(([k, v]) => snd.add(new Option(v, k)));

  const sig = $("sigPresets");
  SIG_PRESETS.forEach((p) => {
    const b = document.createElement("button");
    b.className = "chip";
    b.textContent = p.name;
    b.addEventListener("click", () => setSignature(p));
    sig.appendChild(b);
  });
  const tl = $("talaPresets");
  TALA_PRESETS.forEach((p) => {
    const b = document.createElement("button");
    b.className = "chip";
    b.textContent = `${p.name} · ${p.beats}`;
    b.addEventListener("click", () => setSignature(p));
    tl.appendChild(b);
  });
}

function setSignature(p) {
  if (Metronome.following) return setBeatsInStep(p.beats);
  met.beats = p.beats;
  met.note = p.note;
  met.accents = [...p.accents];
  met.groups = p.groups ? [...p.groups] : null;
  applyMet();
}

function renderDots() {
  const wrap = $("metDots");
  wrap.innerHTML = "";
  const starts = new Set();
  if (met.groups) {
    let i = 0;
    met.groups.forEach((g) => {
      starts.add(i);
      i += g;
    });
  }
  for (let i = 0; i < met.beats; i++) {
    const d = document.createElement("button");
    d.className = "dot" + (starts.has(i) && i > 0 ? " gap" : "");
    d.dataset.level = met.accents[i];
    d.textContent = i + 1;
    d.setAttribute("aria-label", `Beat ${i + 1}`);
    d.addEventListener("click", () => {
      met.accents[i] = (met.accents[i] + 3) % 4; // 3→2→1→0→3
      d.dataset.level = met.accents[i];
      save();
    });
    wrap.appendChild(d);
  }
}

function applyMet(rerender = true) {
  met.bpm = clamp(Math.round(met.bpm), 20, 300);
  if (met.accents.length !== met.beats) {
    const old = met.accents;
    met.accents = Array.from({ length: met.beats }, (_, i) => (i < old.length ? old[i] : 2));
  }
  Metronome.setVolume(met.volume);
  $("metBpm").value = met.bpm;
  $("metBpmNum").textContent = met.bpm;
  $("metTempoName").textContent = tempoName(met.bpm);
  updateBeatOptions();
  $("metBeats").value = met.beats;
  $("metNote").value = met.note;
  $("metSound").value = met.sound;
  $("metVol").value = met.volume;
  $("metVolOut").textContent = Math.round(met.volume * 100) + "%";
  [...$("subSeg").children].forEach((el) => el.classList.toggle("on", +el.dataset.v === met.sub));
  $("trainOn").checked = met.trainer.on;
  $("trainStep").value = met.trainer.step;
  $("trainBars").value = met.trainer.bars;
  $("trainTarget").value = met.trainer.target;
  if (rerender) renderDots();
  if (isSynced() && S.tablaBpm !== met.bpm) {
    S.tablaBpm = met.bpm;
    applyTabla();
  }
  save();
}

$("panel-metronome").querySelectorAll("[data-step]").forEach((b) =>
  b.addEventListener("click", () => {
    met.bpm += +b.dataset.step;
    applyMet(false);
  })
);
$("metBpm").addEventListener("input", (e) => {
  met.bpm = +e.target.value;
  applyMet(false);
});
$("metBeats").addEventListener("change", (e) => {
  if (Metronome.following) return setBeatsInStep(+e.target.value);
  met.beats = +e.target.value;
  met.groups = null;
  applyMet();
});
$("metNote").addEventListener("change", (e) => {
  met.note = +e.target.value;
  applyMet(false);
});
$("subSeg").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  met.sub = +b.dataset.v;
  applyMet(false);
});
$("metSound").addEventListener("change", (e) => {
  met.sound = e.target.value;
  applyMet(false);
});
$("metVol").addEventListener("input", (e) => {
  met.volume = +e.target.value;
  applyMet(false);
});
$("trainOn").addEventListener("change", (e) => {
  met.trainer.on = e.target.checked;
  applyMet(false);
});
for (const [id, key, lo, hi] of [
  ["trainStep", "step", 1, 50],
  ["trainBars", "bars", 1, 64],
  ["trainTarget", "target", 20, 300],
]) {
  $(id).addEventListener("change", (e) => {
    met.trainer[key] = clamp(+e.target.value || lo, lo, hi);
    applyMet(false);
  });
}

// tap tempo
let taps = [];
$("tapBtn").addEventListener("click", () => {
  const now = performance.now();
  if (taps.length && now - taps[taps.length - 1] > 2000) taps = [];
  taps.push(now);
  taps = taps.slice(-6);
  if (taps.length >= 2) {
    const avg = (taps[taps.length - 1] - taps[0]) / (taps.length - 1);
    met.bpm = 60000 / avg;
    applyMet(false);
  }
});

$("metBtn").addEventListener("click", () => (Metronome.playing ? Metronome.stop() : startMetronome()));
Metronome.hooks.onBpm = () => applyMet(false);
Metronome.hooks.onBeat = (beat, sub) => {
  const dots = $("metDots").children;
  for (let i = 0; i < dots.length; i++) dots[i].classList.toggle("active", i === beat && sub === 0);
};
Metronome.hooks.onChange = (on) => {
  if (!on) setTimeout(() => !Metronome.playing && [...$("metDots").children].forEach((d) => d.classList.remove("active")), 120);
  refresh();
};

/* ------------------------------------------------------------------ */
/* Global controls                                                     */
/* ------------------------------------------------------------------ */

let lastSet = { tanpura: true, tabla: true, met: true };

function anyPlaying() {
  return Tanpura.playing || Tabla.playing || Metronome.playing;
}

function stopAll() {
  if (anyPlaying()) {
    lastSet = { tanpura: Tanpura.playing, tabla: Tabla.playing, met: Metronome.playing };
  }
  Tanpura.stop();
  Tabla.stop();
  Metronome.stop();
  clearSleep();
  engine.restoreMaster();
}

function startSet(set) {
  engine.ensureAudio();
  if (set.tanpura) Tanpura.start();
  if (set.tabla) startTabla();
  if (set.met) startMetronome();
}

$("allBtn").addEventListener("click", () => {
  if (anyPlaying()) stopAll();
  else {
    startSet({ tanpura: true, tabla: true, met: true });
    armSleep();
  }
});

// Lock-screen / headset pause → stop everything.
engine.onExternalPause(() => stopAll());

function setBtn(btn, on, label) {
  btn.innerHTML = on ? STOP : PLAY;
  btn.classList.toggle("on", on);
  btn.setAttribute("aria-label", (on ? "Stop " : "Play ") + label);
}

function refresh() {
  setBtn($("tanpuraBtn"), Tanpura.playing, "tanpura");
  $("tpHint").style.visibility = Tanpura.playing ? "hidden" : "visible";
  setBtn($("tablaBtn"), Tabla.playing, "tabla");
  $("tab-tanpura").querySelector(".live").hidden = !Tanpura.playing;
  $("tab-metronome").querySelector(".live").hidden = !Metronome.playing;
  $("tab-tabla").querySelector(".live").hidden = !Tabla.playing;
  $("metSync").hidden = !Metronome.following;
  updateBeatOptions();
  if (Metronome.following) {
    const st = gridStarts();
    const n = uniformStep(st, thekaById(S.taal).theka.length);
    const when = n === 1 ? "a click on every matra" : n ? `a click every ${n} matras` : "a click per vibhag";
    $("metSync").textContent = `In step with the tabla · ${thekaById(S.taal).name} · ${when} · ${S.tablaBpm} matras/min`;
  }
  setBtn($("metBtn"), Metronome.playing, "metronome");
  for (const [id, on] of [
    ["tanpuraStatus", Tanpura.playing],
    ["tablaStatus", Tabla.playing],
    ["metStatus", Metronome.playing],
  ]) {
    $(id).textContent = on ? (id === "tanpuraStatus" && !Tanpura.ready ? "Loading…" : "Playing") : "Stopped";
    $(id).classList.toggle("on", on);
  }
  const names = [];
  if (Tanpura.playing) names.push("Tanpura");
  if (Tabla.playing) names.push("Tabla");
  if (Metronome.playing) names.push("Metronome");
  $("allBtn").textContent = names.length ? "Stop all" : "Start all";
  $("allBtn").classList.toggle("on", names.length > 0);
  $("allStatus").textContent = names.length ? names.join(" · ") : "Nothing playing";
  updateMediaSession();
  updateWake();
}

/* ------------------------------------------------------------------ */
/* Master / settings                                                   */
/* ------------------------------------------------------------------ */

function applyMaster() {
  engine.setMasterVolume(S.master);
  $("masterVol").value = S.master;
  $("masterVolOut").textContent = Math.round(S.master * 100) + "%";
  $("bgToggle").checked = S.background;
  $("wakeToggle").checked = S.wake;
  engine.setBackgroundMode(S.background);
  save();
}
$("masterVol").addEventListener("input", (e) => {
  S.master = +e.target.value;
  applyMaster();
});
$("bgToggle").addEventListener("change", (e) => {
  S.background = e.target.checked;
  applyMaster();
});
$("wakeToggle").addEventListener("change", (e) => {
  S.wake = e.target.checked;
  applyMaster();
  updateWake();
});

/* Sleep timer ------------------------------------------------------- */

let sleepEnd = 0;
let fading = false;

function armSleep() {
  const m = +$("sleepSel").value;
  sleepEnd = m > 0 ? Date.now() + m * 60000 : 0;
  fading = false;
}
function clearSleep() {
  sleepEnd = 0;
  fading = false;
  $("sleepLeft").textContent = "";
}
$("sleepSel").addEventListener("change", () => {
  if (anyPlaying()) armSleep();
  else clearSleep();
});
engine.addTicker(() => {
  if (!sleepEnd) return;
  const left = sleepEnd - Date.now();
  if (left <= 0) {
    stopAll();
    $("sleepSel").value = "0";
    return;
  }
  if (left < 8000 && !fading) {
    fading = true;
    engine.fadeMaster(left / 1000);
  }
});
setInterval(() => {
  if (!sleepEnd) return;
  const s = Math.max(0, Math.round((sleepEnd - Date.now()) / 1000));
  $("sleepLeft").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}, 1000);

/* Wake lock --------------------------------------------------------- */

let wakeLock = null;
async function updateWake() {
  const want = S.wake && anyPlaying() && !document.hidden;
  try {
    if (want && !wakeLock && navigator.wakeLock) {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => (wakeLock = null));
    } else if (!want && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch (_) {
    wakeLock = null;
  }
}
document.addEventListener("visibilitychange", updateWake);

/* Media Session (lock-screen controls) ------------------------------ */

function updateMediaSession() {
  if (!("mediaSession" in navigator)) return;
  const parts = [];
  if (Tanpura.playing) parts.push(`Tanpura (${FIRST_STRING[S.first].label})`);
  if (Tabla.playing) parts.push(`Tabla · ${thekaById(S.taal).name} ${S.tablaBpm}`);
  if (Metronome.playing) parts.push(`Metronome ${met.bpm}`);
  if (!parts.length) {
    navigator.mediaSession.playbackState = "none";
    navigator.mediaSession.metadata = null;
    return;
  }
  navigator.mediaSession.metadata = new MediaMetadata({
    title: parts.join(" + "),
    artist: `Sa = ${NOTES[S.note][0]}`,
    album: "Swaratāla Vaibhava",
    artwork: [
      { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  });
  navigator.mediaSession.playbackState = "playing";
}
if ("mediaSession" in navigator) {
  const set = (a, fn) => {
    try {
      navigator.mediaSession.setActionHandler(a, fn);
    } catch (_) {}
  };
  set("pause", stopAll);
  set("stop", stopAll);
  set("play", () => startSet(lastSet));
}

/* Keyboard ---------------------------------------------------------- */

document.addEventListener("keydown", (e) => {
  if (e.code === "Space" && e.target === document.body) {
    e.preventDefault();
    $("allBtn").click();
  }
});

/* Install + service worker ------------------------------------------ */

let deferredInstall = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstall = e;
  $("installBtn").hidden = false;
});
$("installBtn").addEventListener("click", async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  await deferredInstall.userChoice;
  deferredInstall = null;
  $("installBtn").hidden = true;
});
window.addEventListener("appinstalled", () => ($("installBtn").hidden = true));

// Skip the service worker on localhost (so edits show up immediately) unless ?sw is in the URL.
const isLocal = ["localhost", "127.0.0.1"].includes(location.hostname) && !location.search.includes("sw");
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  if (isLocal) {
    navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister()));
    if (window.caches) caches.keys().then((ks) => ks.forEach((k) => caches.delete(k)));
  } else {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }
}

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

(function rafLoop() {
  engine.runVisuals();
  requestAnimationFrame(rafLoop);
})();

applyI18n();
buildNotes();
showTab(S.tab, false);
buildTaalPicker();
buildTheka();
buildMetControls();
applyTonic();
applyTanpura();
applyTabla();
applyMet();
applyMaster();
refresh();

/* Language switch (Kannada | Hindi) ---------------------------------- */

// Only text and attributes are swapped; nothing is rebuilt and no audio state is
// touched, so whatever is playing carries on.
$("langSeg").addEventListener("click", (e) => {
  const b = e.target.closest("[data-lang-btn]");
  if (b) setLang(b.dataset.langBtn);
});
$("langSeg").addEventListener("keydown", (e) => {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  const next = getLang() === "kn" ? "hi" : "kn";
  setLang(next);
  $("langSeg").querySelector(`[data-lang-btn="${next}"]`).focus();
});
// Re-render dynamic text that may carry native script (status lines, lock-screen title).
onLangChange(() => refresh());

/* About dialog ------------------------------------------------------ */

const aboutDlg = $("aboutDlg");
$("aboutBtn").addEventListener("click", () => {
  if (aboutDlg.showModal) aboutDlg.showModal();
  else aboutDlg.setAttribute("open", "");
});
aboutDlg.addEventListener("click", (e) => {
  if (e.target === aboutDlg) aboutDlg.close(); // tap the dimmed backdrop to dismiss
});
