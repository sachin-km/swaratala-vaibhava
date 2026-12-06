// Shared audio engine: one AudioContext, master chain, background-playback
// plumbing, a worker-driven scheduler clock and a tiny visual-sync queue.

const WORKER_SRC =
  "let id=null;onmessage=e=>{if(e.data==='start'){if(id===null)id=setInterval(()=>postMessage(0),25)}" +
  "else{clearInterval(id);id=null}}";

let ctx = null;
let master = null;
let comp = null;
let reverbSend = null;
let reverbConv = null;
let reverbOn = true;
let streamDest = null;
let audioEl = null;
let noiseBuffer = null;

let backgroundMode = true;
let masterVolume = 0.9;
let users = 0;
let idleTimer = null;
let selfPause = false;
let worker = null;
let fallbackTimer = null;
let externalPauseHandler = () => {};

const tickers = new Set();
const visuals = [];

/* ------------------------------------------------------------------ */
/* Context + master chain                                              */
/* ------------------------------------------------------------------ */

export function getCtx() {
  return ctx;
}

export function ensureAudio() {
  if (!ctx) build();
  if (ctx.state !== "running") ctx.resume().catch(() => {});
  return ctx;
}

function build() {
  const AC = window.AudioContext || window.webkitAudioContext;
  // "playback" favours stability over latency, which is what we want for
  // long-running, pre-scheduled audio (and background playback).
  ctx = new AC({ latencyHint: "playback" });

  master = ctx.createGain();
  master.gain.value = masterVolume;

  comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -10;
  comp.knee.value = 12;
  comp.ratio.value = 4;
  comp.attack.value = 0.004;
  comp.release.value = 0.25;
  master.connect(comp);

  // Shared reverb send (gives tanpura / tabla some room).
  const conv = ctx.createConvolver();
  reverbConv = conv;
  conv.buffer = makeImpulse(2.4, 3);
  reverbSend = ctx.createGain();
  reverbSend.gain.value = 1;
  const wet = ctx.createGain();
  wet.gain.value = 0.9;
  reverbSend.connect(conv);
  conv.connect(wet);
  wet.connect(master);

  try {
    // iOS 17+: tell the OS this is "playback" audio (keeps going when muted/locked).
    if (navigator.audioSession) navigator.audioSession.type = "playback";
  } catch (_) {}

  ctx.onstatechange = () => {
    if (users > 0 && ctx.state !== "running") ctx.resume().catch(() => {});
  };

  route();
}

function makeImpulse(seconds, decay) {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay);
    }
  }
  return buf;
}

// Output routing. In "background mode" the whole mix is piped through a
// MediaStream into a real <audio> element. Browsers treat that as media
// playback, so it keeps running with the screen off / browser in the
// background and shows lock-screen controls via the Media Session API.
//
// The stream → <audio> path adds an extra buffering hop that can crackle or drop
// out on phones, so while the page is on screen the mix goes straight to the
// device output. The <audio> element still plays (silently) so the browser keeps
// the media session; the mix is switched onto the stream only once the page is hidden.
let outTarget = null; // "direct" | "stream"

function setOutput(target) {
  if (target === outTarget) return;
  const prev = outTarget;
  outTarget = target;
  const node = target === "stream" ? streamDest : ctx.destination;
  comp.connect(node);
  if (prev) {
    // overlap for a moment so the hand-over doesn't click
    const old = prev === "stream" ? streamDest : ctx.destination;
    setTimeout(() => {
      try {
        comp.disconnect(old);
      } catch (_) {}
    }, 250);
  }
}

// exposed for tests / tooling
export const _dev = {
  setOutput: (t) => setOutput(t),
  get output() {
    return outTarget;
  },
};

function route() {
  if (backgroundMode && ctx.createMediaStreamDestination) {
    if (!streamDest) {
      streamDest = ctx.createMediaStreamDestination();
      audioEl = new Audio();
      audioEl.srcObject = streamDest.stream;
      audioEl.setAttribute("playsinline", "");
      audioEl.addEventListener("pause", () => {
        if (!selfPause && users > 0) externalPauseHandler();
      });
    }
    setOutput(document.hidden ? "stream" : "direct");
    selfPause = false;
    const p = audioEl.play();
    if (p && p.catch) {
      p.catch(() => {
        // Element couldn't start (policy / unsupported) → stay on direct output.
        selfPause = true;
        setOutput("direct");
      });
    }
  } else {
    setOutput("direct");
    if (audioEl) {
      selfPause = true;
      audioEl.pause();
    }
  }
}

export function setBackgroundMode(on) {
  backgroundMode = !!on;
  if (ctx) route();
}

export function setMasterVolume(v) {
  masterVolume = v;
  if (master) master.gain.setTargetAtTime(v, ctx.currentTime, 0.03);
}

export function fadeMaster(seconds) {
  if (!master) return;
  const t = ctx.currentTime;
  master.gain.cancelScheduledValues(t);
  master.gain.setValueAtTime(master.gain.value, t);
  master.gain.linearRampToValueAtTime(0.0001, t + seconds);
}

export function restoreMaster() {
  if (!master) return;
  master.gain.cancelScheduledValues(ctx.currentTime);
  master.gain.setValueAtTime(masterVolume, ctx.currentTime);
}

// Analyser on the final mix (handy for level meters / debugging).
export function createAnalyser() {
  ensureAudio();
  const a = ctx.createAnalyser();
  a.fftSize = 2048;
  comp.connect(a);
  return a;
}

export function onExternalPause(fn) {
  externalPauseHandler = fn;
}

/* ------------------------------------------------------------------ */
/* Buses                                                               */
/* ------------------------------------------------------------------ */

export function createBus(volume, reverbAmount = 0) {
  const c = ensureAudio();
  const g = c.createGain();
  g.gain.value = volume;
  g.connect(master);
  let send = null;
  if (reverbAmount > 0) {
    send = c.createGain();
    send.gain.value = reverbAmount;
    g.connect(send);
    send.connect(reverbSend);
  }
  return {
    input: g,
    setVolume(v) {
      g.gain.setTargetAtTime(v, c.currentTime, 0.03);
    },
    close(tau = 0.05) {
      const t = c.currentTime;
      g.gain.cancelScheduledValues(t);
      g.gain.setTargetAtTime(0, t, tau);
      setTimeout(() => {
        try {
          g.disconnect();
          if (send) send.disconnect();
        } catch (_) {}
      }, tau * 8000 + 150);
    },
  };
}

/* ------------------------------------------------------------------ */
/* Small synth helpers shared by tabla + metronome                     */
/* ------------------------------------------------------------------ */

export function getNoise() {
  if (!noiseBuffer) {
    const n = ctx.sampleRate;
    noiseBuffer = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = noiseBuffer.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuffer;
}

export function tone(out, t, { f0, f1 = f0, glide = 0.03, peak, dec, type = "sine" }) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + glide);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(Math.max(peak, 0.0002), t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dec);
  o.connect(g);
  g.connect(out);
  o.start(t);
  o.stop(t + dec + 0.05);
}

export function noise(out, t, { freq, q = 1, peak, dec, type = "bandpass" }) {
  const s = ctx.createBufferSource();
  s.buffer = getNoise();
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(Math.max(peak, 0.0002), t + 0.001);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dec);
  s.connect(f);
  f.connect(g);
  g.connect(out);
  s.start(t, Math.random() * 0.5, dec + 0.05);
}

/* ------------------------------------------------------------------ */
/* Scheduler clock (Web Worker so it isn't throttled in the background) */
/* ------------------------------------------------------------------ */

// How far ahead (seconds) schedulers should queue audio. While the page is in
// the background the main thread can be throttled, so queue much further ahead
// to avoid dropouts; in the foreground stay short so tempo changes feel instant.
export function lookahead(base) {
  return document.hidden ? Math.max(base, 1.5) : base;
}

export function addTicker(fn) {
  tickers.add(fn);
  return () => tickers.delete(fn);
}

function runTickers() {
  tickers.forEach((fn) => {
    try {
      fn();
    } catch (e) {
      console.error(e);
    }
  });
  pruneVisuals();
}

function startTimer() {
  if (worker || fallbackTimer) return;
  try {
    const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: "text/javascript" }));
    worker = new Worker(url);
    worker.onmessage = runTickers;
    worker.postMessage("start");
  } catch (_) {
    fallbackTimer = setInterval(runTickers, 25);
  }
}

function stopTimer() {
  if (worker) {
    worker.postMessage("stop");
    worker.terminate();
    worker = null;
  }
  if (fallbackTimer) {
    clearInterval(fallbackTimer);
    fallbackTimer = null;
  }
}

// Modules call retain() when they start making sound and release() when done.
export function retain() {
  users++;
  clearTimeout(idleTimer);
  ensureAudio();
  startTimer();
  if (backgroundMode && audioEl && audioEl.paused) {
    selfPause = false;
    audioEl.play().catch(() => {});
  }
}

export function release() {
  users = Math.max(0, users - 1);
  if (users === 0) {
    idleTimer = setTimeout(() => {
      stopTimer();
      if (audioEl) {
        selfPause = true;
        audioEl.pause();
      }
    }, 3000);
  }
}

// The convolver reverb is the heaviest node in the graph. With the screen off the phone
// runs the page on its slow cores, so drop the reverb then (it comes straight back when
// the app is on screen again) to keep the audio from stuttering.
function setReverb(on) {
  if (!ctx || !reverbConv || on === reverbOn) return;
  reverbOn = on;
  try {
    if (on) reverbSend.connect(reverbConv);
    else reverbSend.disconnect(reverbConv);
  } catch (_) {}
}

document.addEventListener("visibilitychange", () => {
  setReverb(!document.hidden);
  if (ctx && streamDest && backgroundMode) {
    setOutput(document.hidden ? "stream" : "direct");
  }
  if (!document.hidden && ctx && users > 0 && ctx.state !== "running") {
    ctx.resume().catch(() => {});
  }
});

/* ------------------------------------------------------------------ */
/* Visual sync queue                                                   */
/* ------------------------------------------------------------------ */

export function queueVisual(time, fn) {
  visuals.push({ time, fn });
}

function latency() {
  return ctx ? ctx.outputLatency || ctx.baseLatency || 0 : 0;
}

function pruneVisuals() {
  if (!ctx) return;
  const t = ctx.currentTime - 2;
  for (let i = visuals.length - 1; i >= 0; i--) if (visuals[i].time < t) visuals.splice(i, 1);
}

export function runVisuals() {
  if (!ctx || !visuals.length) return;
  const t = ctx.currentTime - latency();
  for (let i = 0; i < visuals.length; ) {
    if (visuals[i].time <= t) {
      const v = visuals.splice(i, 1)[0];
      v.fn();
    } else i++;
  }
}

export function clearVisuals() {
  visuals.length = 0;
}
