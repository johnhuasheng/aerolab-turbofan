// ============================================================================
// AEROLAB CF-X1000 · 48kHz Stereo Cinematic Trailer Score & Jet SFX Generator
// Cue-locked to the 40.0s 8-Act Storyboard (Hans Zimmer Industrial Sci-Fi Style)
// ============================================================================
'use strict';
const fs = require('fs');
const path = require('path');

const SR = 48000;
const DUR = 40.0;
const N = Math.floor(SR * DUR);
const L = new Float32Array(N);
const R = new Float32Array(N);
const TAU = Math.PI * 2;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const midi2hz = m => 440 * Math.pow(2, (m - 69) / 12);

// Deterministic PRNG for clean repeatable noise
let seed = 133742;
function rand() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return (seed / 4294967296) * 2 - 1;
}

// 1. Add Cinematic Sub-Drop / Taiko Impact Boom at exact cue timestamp!
function addImpact(t0, dur, fStart, fEnd, amp, punch) {
  const i0 = Math.max(0, Math.floor(t0 * SR));
  const len = Math.min(N - i0, Math.floor(dur * SR));
  let ph = 0, lpNoise = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const u = t / dur;
    const env = Math.pow(1 - u, 2.4) * sstep(0, 0.008, t);
    const freq = fEnd + (fStart - fEnd) * Math.exp(-t * 14);
    ph += (TAU * freq) / SR;
    const sub = Math.sin(ph) + 0.35 * Math.sin(ph * 2) * Math.exp(-t * 22);
    // Transient crisp attack crack
    const w = rand();
    lpNoise = 0.88 * lpNoise + 0.12 * w;
    const transient = lpNoise * Math.exp(-t * 38) * (punch || 0.7);
    const sig = (sub * 0.85 + transient) * env * amp;
    L[i0 + i] += sig * 1.02;
    R[i0 + i] += sig * 0.98;
  }
}

// 2. Add Metallic Sci-Fi Whoosh / Transition Riser peaking at tPeak
function addRiserWhoosh(tPeak, riseDur, tailDur, amp, panDir) {
  const tStart = tPeak - riseDur;
  const i0 = Math.max(0, Math.floor(tStart * SR));
  const i1 = Math.min(N, Math.floor((tPeak + tailDur) * SR));
  let b1 = 0, b2 = 0, ph = 0;
  for (let i = i0; i < i1; i++) {
    const t = i / SR;
    const env = t < tPeak
      ? Math.pow(clamp((t - tStart) / riseDur, 0, 1), 2.6)
      : Math.pow(clamp(1 - (t - tPeak) / tailDur, 0, 1), 2.1);
    const sweep = t < tPeak ? (t - tStart) / riseDur : 1.0 - 0.5 * ((t - tPeak) / tailDur);
    const cutoff = clamp(0.015 + 0.28 * sweep * sweep, 0.01, 0.45);
    const w = rand();
    b1 += cutoff * (w - b1 + 0.65 * (b1 - b2));
    b2 += cutoff * (b1 - b2);
    const bp = b1 - b2;
    ph += (TAU * (140 + 680 * sweep * sweep)) / SR;
    const tonal = Math.sin(ph) * 0.22;
    const pan = 0.5 + 0.35 * Math.sin((sweep - 0.5) * Math.PI) * (panDir || 1);
    const s = (bp * 0.9 + tonal) * env * amp;
    L[i] += s * Math.sqrt(1 - pan);
    R[i] += s * Math.sqrt(pan);
  }
}

// 3. Add High-Energy Capacitor Igniter Spark Snaps (Act 2: 5.5s .. 6.25s)
function addSparkSnap(t0) {
  const i0 = Math.floor(t0 * SR);
  const len = Math.floor(0.045 * SR);
  let ph = 0;
  for (let i = 0; i < len && i0 + i < N; i++) {
    const t = i / SR;
    const env = Math.exp(-t * 95);
    ph += (TAU * (3200 * Math.exp(-t * 45) + 480)) / SR;
    const s = (Math.sign(Math.sin(ph)) * 0.45 + rand() * 0.65) * env * 0.32;
    L[i0 + i] += s * 0.9;
    R[i0 + i] += s * 1.1;
  }
}

// ============================================================================
// BUILD MUSICAL SCORE (D Minor Epic Progression: Dm -> Bb -> F -> C / Gm -> A7)
// Tempo = 125 BPM (1 beat = 0.48s, 1 bar = 1.92s, 16th note = 0.12s)
// ============================================================================
const CHORDS = [
  // [startSec, endSec, bassMidi, [padMidiNotes], [arpMidiNotes]]
  [0.0,  4.8,  38, [50, 57, 62, 65], [50, 57, 62, 65, 69, 65, 62, 57]], // Dm
  [4.8,  10.2, 34, [46, 53, 58, 62], [46, 53, 58, 62, 65, 62, 58, 53]], // Bbmaj7
  [10.2, 15.8, 41, [53, 57, 60, 65], [53, 60, 65, 69, 72, 69, 65, 60]], // F
  [15.8, 20.8, 36, [48, 55, 60, 64], [48, 55, 60, 64, 67, 64, 60, 55]], // C
  [20.8, 26.2, 38, [50, 57, 62, 69], [50, 57, 62, 69, 74, 69, 62, 57]], // Dm9
  [26.2, 31.4, 34, [46, 53, 62, 65], [58, 62, 65, 70, 74, 70, 65, 62]], // Bb (TOGA Climax!)
  [31.4, 36.2, 33, [45, 52, 57, 61], [57, 61, 64, 69, 73, 69, 64, 61]], // A7sus4 -> A7 tension
  [36.2, 40.0, 38, [38, 50, 57, 62], [50, 57, 62, 69, 74, 69, 62, 57]]  // Final Hero DmResolve
];

function getChord(t) {
  for (let i = 0; i < CHORDS.length; i++) {
    if (t < CHORDS[i][1]) return CHORDS[i];
  }
  return CHORDS[CHORDS.length - 1];
}

// Synthesize continuous Pad + Pulsing Sub-Bass + 16th-Note Sci-Fi Arpeggiator + Real-Time Engine Acoustics!
let bassPh = 0, arpPh1 = 0, arpPh2 = 0;
const padPhL = [0, 0, 0, 0], padPhR = [0.2, 0.4, 0.6, 0.8];
let fanPh1 = 0, fanPh2 = 0, corePh = 0, roarLP = 0, revBP1 = 0, revBP2 = 0;

for (let i = 0; i < N; i++) {
  const t = i / SR;
  const ch = getChord(t);
  const masterFade = sstep(0.0, 0.6, t) * sstep(40.0, 37.6, t);

  // Intensity curve across the 40s film
  const musicDrive = t < 4.8
    ? 0.35 + 0.35 * (t / 4.8)
    : t < 26.2
      ? 0.78
      : t < 36.2
        ? 0.96
        : 0.72 * sstep(40.0, 36.5, t);

  // 1. Warm Stereo Detuned Saw/Triangle Orchestra Pad
  let padL = 0, padR = 0;
  for (let k = 0; k < 4; k++) {
    const f = midi2hz(ch[3][k]);
    padPhL[k] = (padPhL[k] + (TAU * f * 0.997) / SR) % TAU;
    padPhR[k] = (padPhR[k] + (TAU * f * 1.003) / SR) % TAU;
    // Soft rich waveform (fundamental + 2nd + 3rd harmonic)
    const wL = Math.sin(padPhL[k]) + 0.35 * Math.sin(padPhL[k] * 2) + 0.15 * Math.sin(padPhL[k] * 3);
    const wR = Math.sin(padPhR[k]) + 0.35 * Math.sin(padPhR[k] * 2) + 0.15 * Math.sin(padPhR[k] * 3);
    padL += wL * 0.045;
    padR += wR * 0.045;
  }

  // 2. Driving Sidechained Sub-Bass
  const beatPos = (t / 0.24) % 1.0; // 8th-note pulse
  const bassPulse = (t > 4.8 && t < 36.2) ? (0.45 + 0.55 * Math.exp(-beatPos * 3.8)) : 0.75;
  const fBass = midi2hz(ch[2]);
  bassPh = (bassPh + (TAU * fBass) / SR) % TAU;
  const subSig = (Math.sin(bassPh) + 0.28 * Math.tanh(Math.sin(bassPh * 2) * 1.8)) * 0.19 * bassPulse * musicDrive;

  // 3. Crisp 16th-Note Precision Engineering Arpeggiator
  const step16 = Math.floor(t / 0.12);
  const pos16 = (t / 0.12) % 1.0;
  const arpNote = ch[4][step16 % 8];
  const fArp = midi2hz(arpNote);
  arpPh1 = (arpPh1 + (TAU * fArp) / SR) % TAU;
  arpPh2 = (arpPh2 + (TAU * fArp * 2.002) / SR) % TAU;
  const arpEnv = Math.exp(-pos16 * 5.2) * sstep(0, 0.04, pos16) * (t < 36.4 ? 1 : 0.25);
  const arpHarm = 0.2 + 0.6 * musicDrive;
  const arpSig = (Math.sin(arpPh1) + arpHarm * Math.sin(arpPh2)) * 0.075 * arpEnv * musicDrive;
  const arpPan = 0.5 + 0.32 * Math.sin(step16 * 0.9);

  // 4. Synchronized CF-X1000 Turbofan Engine Acoustic Profile!
  // Matches exact engine RPM timeline in promo_renderer:
  // 0..5.5s slow windmilling -> 6.2s Light-Off spool up -> 26.2..31.4s 100% TOGA -> 31.6..34.0s Reverser Rush!
  let n1 = 0.08, n2 = 0.15;
  if (t < 5.8) { n1 = 0.06 + 0.10 * (t / 5.8); n2 = 0.12 + 0.16 * (t / 5.8); }
  else if (t < 10.2) { const u = (t - 5.8) / 4.4; n1 = 0.16 + 0.48 * u; n2 = 0.28 + 0.50 * u; }
  else if (t < 26.2) { n1 = 0.62; n2 = 0.78; }
  else if (t < 34.2) { const u = sstep(26.2, 27.8, t); n1 = 0.62 + 0.38 * u; n2 = 0.78 + 0.22 * u; }
  else { const u = sstep(34.2, 38.5, t); n1 = 1.0 - 0.45 * u; n2 = 1.0 - 0.30 * u; }

  // Quiet engine slightly during flat specimen layout (15.8..20.2s) so music shines
  const engPresence = (t > 15.8 && t < 19.6) ? 0.28 : 1.0;
  const fFan = 55 + n1 * 480;
  const fCore = 320 + n2 * 1650;
  fanPh1 = (fanPh1 + (TAU * fFan) / SR) % TAU;
  fanPh2 = (fanPh2 + (TAU * fFan * 1.5) / SR) % TAU;
  corePh = (corePh + (TAU * fCore) / SR) % TAU;

  const wn = rand();
  roarLP = 0.94 * roarLP + 0.06 * wn;
  const jetSound = (
    (Math.sin(fanPh1) * 0.022 + Math.sin(fanPh2) * 0.012) * n1 +
    Math.sin(corePh) * 0.010 * n2 +
    roarLP * 0.14 * Math.pow(n1, 1.5)
  ) * engPresence;

  // Thrust reverser high-velocity cascade rush between 31.6s and 34.0s!
  const revEnv = sstep(31.5, 31.9, t) * sstep(34.2, 33.7, t);
  revBP1 += 0.18 * (wn - revBP1 + 0.4 * (revBP1 - revBP2));
  revBP2 += 0.18 * (revBP1 - revBP2);
  const revRush = (revBP1 - revBP2) * revEnv * 0.22;

  L[i] += (padL * musicDrive + subSig + arpSig * (1 - arpPan * 0.5) + jetSound + revRush * 1.05) * masterFade;
  R[i] += (padR * musicDrive + subSig + arpSig * (0.5 + arpPan * 0.5) + jetSound + revRush * 0.95) * masterFade;
}

// ============================================================================
// LAYER CINEMATIC CUE IMPACTS, SPARKS & TRANSITION WHOOSHES!
// ============================================================================
addImpact(0.08, 1.6, 95, 34, 0.55, 0.5);           // Act 1 Opening Deep Sub Boom
addRiserWhoosh(4.80, 1.2, 0.55, 0.34, 1);          // Act 2 Laser Cutaway Reveal Sweep
[5.65, 5.78, 5.91, 6.02, 6.13, 6.22].forEach(ts => addSparkSnap(ts)); // High-energy Igniter Snaps!
addImpact(6.28, 1.9, 130, 36, 0.72, 0.95);         // Combustor Fuel Light-Off Massive Boom!
addRiserWhoosh(10.20, 1.3, 0.65, 0.36, -1);        // Act 3 Studio Shift & Full 1,889-Part Explosion
addImpact(10.22, 1.5, 105, 38, 0.52, 0.65);
addRiserWhoosh(15.80, 1.1, 0.5, 0.30, 1);          // Act 4 Bento Specimen Matrix Formation
addImpact(15.82, 1.3, 98, 40, 0.46, 0.55);
addRiserWhoosh(19.60, 0.95, 0.35, 0.42, -1);       // Rapid Snap Re-Assembly Rush!
addImpact(19.62, 1.4, 145, 35, 0.68, 1.1);         // Mechanical Lock-In Slam!
addRiserWhoosh(20.80, 0.8, 0.45, 0.28, 1);         // Act 5 Laser CT & Blueprint Scan
addRiserWhoosh(26.20, 1.5, 0.7, 0.44, -1);         // Act 6 100% TOGA Thermal Climax Drop!
addImpact(26.22, 2.0, 125, 33, 0.75, 0.9);
addImpact(28.14, 1.2, 95, 36, 0.45, 0.6);          // Mid-climax war drum hit
addImpact(30.06, 1.2, 95, 36, 0.45, 0.6);
addRiserWhoosh(31.55, 0.8, 0.5, 0.38, 1);          // Act 7 Thrust Reverser Deploy Hit!
addImpact(31.58, 1.5, 120, 38, 0.62, 0.85);
addRiserWhoosh(34.00, 0.7, 0.5, 0.30, -1);         // Gull-Wing Cowls Opening Sweep
addImpact(36.20, 3.2, 105, 32, 0.68, 0.75);        // Act 8 Final Hero Cutaway Resolve Boom

// Soft Limiter + Normalize to -1.0 dBFS for punchy broadcast loudness without clipping!
let peak = 0.001;
for (let i = 0; i < N; i++) {
  L[i] = Math.tanh(L[i] * 1.18);
  R[i] = Math.tanh(R[i] * 1.18);
  const m = Math.max(Math.abs(L[i]), Math.abs(R[i]));
  if (m > peak) peak = m;
}
const normGain = 0.89 / peak;

// Write standard 48kHz 16-bit Stereo PCM WAV file
const outDir = __dirname;
const wavPath = path.join(outDir, 'promo_audio.wav');
const dataBytes = N * 4;
const buf = Buffer.alloc(44 + dataBytes);
buf.write('RIFF', 0);
buf.writeUInt32LE(36 + dataBytes, 4);
buf.write('WAVE', 8);
buf.write('fmt ', 12);
buf.writeUInt32LE(16, 16);
buf.writeUInt16LE(1, 20);       // PCM
buf.writeUInt16LE(2, 22);       // Stereo
buf.writeUInt32LE(SR, 24);
buf.writeUInt32LE(SR * 4, 28);
buf.writeUInt16LE(4, 32);
buf.writeUInt16LE(16, 34);
buf.write('data', 36);
buf.writeUInt32LE(dataBytes, 40);

let off = 44;
for (let i = 0; i < N; i++) {
  const sL = Math.round(clamp(L[i] * normGain, -1, 1) * 32767);
  const sR = Math.round(clamp(R[i] * normGain, -1, 1) * 32767);
  buf.writeInt16LE(sL, off);
  buf.writeInt16LE(sR, off + 2);
  off += 4;
}
fs.writeFileSync(wavPath, buf);
console.log('Generated stereo WAV:', wavPath, 'Size:', buf.length, 'Peak:', peak.toFixed(3));
