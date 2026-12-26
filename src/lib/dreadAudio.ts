type AudioWindow = {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
};

type Voice = {
  osc: OscillatorNode;
  gain: GainNode;
};

let context: AudioContext | null = null;
let master: GainNode | null = null;
let droneNodes: AudioNode[] = [];
let timers: number[] = [];
let enabled = false;
let generation = 0;

const MASTER_LOWPASS_HZ = 1250;
const MASTER_GAIN = 0.22;
const FADE_IN_S = 0.4;

function audioWindow(): AudioWindow | null {
  if (typeof window === "undefined") return null;
  return window as unknown as AudioWindow;
}

function ensureContext(): AudioContext | null {
  const win = audioWindow();
  if (!win) return null;
  const Ctor = win.AudioContext || win.webkitAudioContext;
  if (!Ctor) return null;
  if (!context) context = new Ctor();
  return context;
}

function lowpass(ctx: AudioContext, frequency: number, q = 0.7): BiquadFilterNode {
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = frequency;
  filter.Q.value = q;
  return filter;
}

function bandpass(ctx: AudioContext, frequency: number, q: number): BiquadFilterNode {
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = frequency;
  filter.Q.value = q;
  return filter;
}

function saturationCurve(): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(1024 * Float32Array.BYTES_PER_ELEMENT));
  for (let i = 0; i < curve.length; i += 1) {
    const x = (i * 2) / (curve.length - 1) - 1;
    curve[i] = Math.tanh(x * 1.55);
  }
  return curve;
}

function cavernImpulse(ctx: AudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 3.4);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    let smoothed = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      smoothed = smoothed * 0.93 + white * 0.07;
      const decay = (1 - i / length) ** 1.7;
      data[i] = smoothed * decay * 0.46;
    }
  }
  return buffer;
}

function noiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let smoothed = 0;
  for (let i = 0; i < length; i += 1) {
    smoothed = smoothed * 0.9 + (Math.random() * 2 - 1) * 0.1;
    data[i] = smoothed;
  }
  return buffer;
}

function later(ms: number, token: number, fn: () => void): void {
  const id = window.setTimeout(() => {
    if (!enabled || token !== generation) return;
    fn();
  }, ms);
  timers.push(id);
}

function clearTimers(): void {
  for (const id of timers) window.clearTimeout(id);
  timers = [];
}

function connectVoice(ctx: AudioContext, dest: AudioNode, freq: number, type: OscillatorType, gainValue: number): Voice {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.value = freq;
  const gain = ctx.createGain();
  gain.gain.value = gainValue;
  osc.connect(gain);
  gain.connect(dest);
  osc.start();
  droneNodes.push(osc, gain);
  return { osc, gain };
}

function scheduleSwell(ctx: AudioContext, swell: GainNode, tone: BiquadFilterNode, token: number): void {
  const cycle = 11 + Math.random() * 5;
  const now = ctx.currentTime;
  const peak = 0.82 + Math.random() * 0.14;
  const trough = 0.38 + Math.random() * 0.08;
  const openHz = 780 + Math.random() * 70;
  const closedHz = 460 + Math.random() * 50;
  swell.gain.cancelScheduledValues(now);
  swell.gain.setValueAtTime(Math.max(swell.gain.value, 0.0001), now);
  swell.gain.linearRampToValueAtTime(peak, now + cycle * 0.48);
  swell.gain.linearRampToValueAtTime(trough, now + cycle);
  tone.frequency.cancelScheduledValues(now);
  tone.frequency.setValueAtTime(tone.frequency.value, now);
  tone.frequency.linearRampToValueAtTime(openHz, now + cycle * 0.5);
  tone.frequency.linearRampToValueAtTime(closedHz, now + cycle);
  later(cycle * 1000, token, () => scheduleSwell(ctx, swell, tone, token));
}

function playSteelChamberHit(ctx: AudioContext, dest: AudioNode, opening = false): void {
  const now = ctx.currentTime;
  const attack = opening ? 0.48 : 0.7;
  const tail = opening ? 5.2 : 4.6;
  const root = 96 + Math.random() * 12;
  const filter = lowpass(ctx, 900, 0.55);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(opening ? 0.62 : 0.5, now + attack);
  gain.gain.linearRampToValueAtTime(0.22, now + attack + 1.5);
  gain.gain.linearRampToValueAtTime(0.0001, now + tail);

  const partials = [
    { ratio: 1, type: "sine" as OscillatorType, level: 0.55 },
    { ratio: 2.02, type: "sine" as OscillatorType, level: 0.34 },
    { ratio: 3.01, type: "triangle" as OscillatorType, level: 0.22 },
    { ratio: 4.12, type: "sine" as OscillatorType, level: 0.14 },
    { ratio: 5.35, type: "triangle" as OscillatorType, level: 0.08 },
  ];
  for (const partial of partials) {
    const osc = ctx.createOscillator();
    osc.type = partial.type;
    const startHz = Math.min(820, root * partial.ratio);
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.linearRampToValueAtTime(startHz * 0.97, now + tail);
    const partialGain = ctx.createGain();
    partialGain.gain.value = partial.level;
    osc.connect(partialGain);
    partialGain.connect(filter);
    osc.start(now);
    osc.stop(now + tail + 0.05);
  }

  filter.connect(gain);
  gain.connect(dest);
}

function scheduleSteelHit(ctx: AudioContext, dest: AudioNode, token: number): void {
  playSteelChamberHit(ctx, dest);
  later(6000 + Math.random() * 4000, token, () => scheduleSteelHit(ctx, dest, token));
}

function startTelemetry(ctx: AudioContext, dest: AudioNode): void {
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer(ctx, 8);
  noise.loop = true;
  const filter = bandpass(ctx, 360, 1.1);
  const tone = lowpass(ctx, 820, 0.55);
  const gain = ctx.createGain();
  gain.gain.value = 0.11;

  const sweep = ctx.createOscillator();
  sweep.type = "sine";
  sweep.frequency.value = 1 / 12;
  const sweepDepth = ctx.createGain();
  sweepDepth.gain.value = 180;
  sweep.connect(sweepDepth);
  sweepDepth.connect(filter.frequency);
  sweep.start();

  const harmonic = ctx.createOscillator();
  harmonic.type = "triangle";
  harmonic.frequency.value = 214;
  const harmonicGain = ctx.createGain();
  harmonicGain.gain.value = 0.05;
  const harmonicSweep = ctx.createOscillator();
  harmonicSweep.type = "sine";
  harmonicSweep.frequency.value = 1 / 15;
  const harmonicDepth = ctx.createGain();
  harmonicDepth.gain.value = 70;
  harmonicSweep.connect(harmonicDepth);
  harmonicDepth.connect(harmonic.frequency);
  harmonic.connect(harmonicGain);
  harmonicGain.connect(tone);
  harmonic.start();
  harmonicSweep.start();

  noise.connect(filter);
  filter.connect(tone);
  tone.connect(gain);
  gain.connect(dest);
  noise.start();
  droneNodes.push(noise, filter, tone, gain, sweep, sweepDepth, harmonic, harmonicGain, harmonicSweep, harmonicDepth);
}

function startDrone(ctx: AudioContext): void {
  if (master) return;
  generation += 1;
  const token = generation;

  const output = ctx.createGain();
  output.gain.value = 0.0001;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -10;
  compressor.knee.value = 16;
  compressor.ratio.value = 10;
  compressor.attack.value = 0.008;
  compressor.release.value = 0.18;

  const shaper = ctx.createWaveShaper();
  shaper.curve = saturationCurve();
  shaper.oversample = "2x";

  const masterFilter = lowpass(ctx, MASTER_LOWPASS_HZ, 0.55);
  const rolloff = lowpass(ctx, MASTER_LOWPASS_HZ + 80, 0.45);
  const tone = lowpass(ctx, 820, 0.5);
  const swell = ctx.createGain();
  swell.gain.value = 0.58;

  const dry = ctx.createGain();
  dry.gain.value = 0.84;
  const wet = ctx.createGain();
  wet.gain.value = 0.26;
  const convolver = ctx.createConvolver();
  convolver.buffer = cavernImpulse(ctx);

  const mix = ctx.createGain();
  mix.gain.value = 0.92;

  const sub = connectVoice(ctx, mix, 48, "sine", 0.34);
  const mainframe = connectVoice(ctx, mix, 74, "sine", 0.22);
  mainframe.osc.detune.value = -5;
  const body = connectVoice(ctx, mix, 102, "triangle", 0.12);
  connectVoice(ctx, mix, 148, "triangle", 0.18);
  connectVoice(ctx, mix, 196, "sine", 0.14);
  connectVoice(ctx, mix, 247, "triangle", 0.11);
  connectVoice(ctx, mix, 311, "sine", 0.08);
  const brass = connectVoice(ctx, mix, 165, "sawtooth", 0.055);
  const brassFilter = lowpass(ctx, 620, 0.6);
  brass.gain.disconnect();
  brass.gain.connect(brassFilter);
  brassFilter.connect(mix);
  connectVoice(ctx, mix, 392, "triangle", 0.05);

  const drift = ctx.createOscillator();
  drift.type = "sine";
  drift.frequency.value = 1 / 14;
  const driftDepth = ctx.createGain();
  driftDepth.gain.value = 6;
  drift.connect(driftDepth);
  driftDepth.connect(mainframe.osc.detune);
  drift.start();

  const breath = ctx.createOscillator();
  breath.type = "sine";
  breath.frequency.value = 1 / 10.5;
  const breathDepth = ctx.createGain();
  breathDepth.gain.value = 0.08;
  breath.connect(breathDepth);
  breathDepth.connect(sub.gain.gain);
  breath.start();

  mix.connect(tone);
  tone.connect(swell);
  swell.connect(shaper);
  shaper.connect(masterFilter);
  masterFilter.connect(rolloff);
  rolloff.connect(dry);
  rolloff.connect(convolver);
  convolver.connect(wet);
  dry.connect(output);
  wet.connect(output);
  output.connect(compressor);
  compressor.connect(ctx.destination);

  startTelemetry(ctx, swell);
  playSteelChamberHit(ctx, swell, true);

  output.gain.linearRampToValueAtTime(MASTER_GAIN, ctx.currentTime + FADE_IN_S);
  master = output;
  droneNodes.push(
    output,
    compressor,
    shaper,
    masterFilter,
    rolloff,
    tone,
    swell,
    dry,
    wet,
    convolver,
    mix,
    brassFilter,
    drift,
    driftDepth,
    breath,
    breathDepth,
  );

  scheduleSwell(ctx, swell, tone, token);
  later(6000 + Math.random() * 4000, token, () => scheduleSteelHit(ctx, swell, token));
}

function stopDrone(ctx: AudioContext): void {
  generation += 1;
  clearTimers();
  if (!master) return;
  const fading = master;
  fading.gain.cancelScheduledValues(ctx.currentTime);
  fading.gain.setValueAtTime(Math.max(fading.gain.value, 0.0001), ctx.currentTime);
  fading.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
  const nodes = droneNodes;
  master = null;
  droneNodes = [];
  window.setTimeout(() => {
    for (const node of nodes) {
      try {
        if ("stop" in node && typeof node.stop === "function") node.stop();
        node.disconnect();
      } catch {
        // Node may already be stopped after the fade.
      }
    }
  }, 420);
}

export function isDreadAudioOn(): boolean {
  return enabled;
}

export async function setDreadAudio(on: boolean): Promise<boolean> {
  const ctx = ensureContext();
  if (!ctx) return false;
  if (ctx.state === "suspended") await ctx.resume();
  enabled = on;
  if (on) startDrone(ctx);
  else stopDrone(ctx);
  return enabled;
}

export function playWatchClick(): void {
  // Dashboard actions stay silent so the soundscape never emits a short click or bark.
}
