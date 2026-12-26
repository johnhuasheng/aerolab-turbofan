// ============================================================================
// AEROLAB ULTIMATE · Procedural WebAudio Turbofan Acoustic Synthesizer
// Synthesizes authentic N1 fan buzz-saw harmonics, N2 core compressor whine,
// broadband jet exhaust roar, thrust-reverser rush, igniter sparks & light-off!
// ============================================================================
window.AeroAudio = (function () {
  'use strict';
  let ctx = null;
  let enabled = false;
  let master = null;
  let fanOsc1 = null, fanOsc2 = null, fanGain = null;
  let coreOsc = null, coreGain = null;
  let roarFilter = null, roarGain = null;
  let revFilter = null, revGain = null;

  function createNoiseBuffer(ac) {
    const len = ac.sampleRate * 2;
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + w * 0.029;
      b1 = 0.985 * b1 + w * 0.032;
      b2 = 0.950 * b2 + w * 0.048;
      d[i] = (b0 + b1 + b2 + w * 0.18) * 0.55;
    }
    return buf;
  }

  function init() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.0;
    master.connect(ctx.destination);

    // N1 Fan Blade-Passing Harmonic Tone (22 blades * RPS)
    fanOsc1 = ctx.createOscillator();
    fanOsc1.type = 'sawtooth';
    fanOsc2 = ctx.createOscillator();
    fanOsc2.type = 'triangle';
    const fanFilter = ctx.createBiquadFilter();
    fanFilter.type = 'bandpass';
    fanFilter.frequency.value = 420;
    fanFilter.Q.value = 3.2;
    fanGain = ctx.createGain();
    fanGain.gain.value = 0.0;
    fanOsc1.connect(fanFilter);
    fanOsc2.connect(fanFilter);
    fanFilter.connect(fanGain);
    fanGain.connect(master);
    fanOsc1.start();
    fanOsc2.start();

    // N2 High-Pressure Compressor Turbine Whine
    coreOsc = ctx.createOscillator();
    coreOsc.type = 'sine';
    coreGain = ctx.createGain();
    coreGain.gain.value = 0.0;
    coreOsc.connect(coreGain);
    coreGain.connect(master);
    coreOsc.start();

    // Broadband Jet Exhaust Roar
    const noiseBuf = createNoiseBuffer(ctx);
    const nSrc1 = ctx.createBufferSource();
    nSrc1.buffer = noiseBuf;
    nSrc1.loop = true;
    roarFilter = ctx.createBiquadFilter();
    roarFilter.type = 'lowpass';
    roarFilter.frequency.value = 280;
    roarGain = ctx.createGain();
    roarGain.gain.value = 0.0;
    nSrc1.connect(roarFilter);
    roarFilter.connect(roarGain);
    roarGain.connect(master);
    nSrc1.start();

    // Thrust Reverser Cascade High-Velocity Rush
    const nSrc2 = ctx.createBufferSource();
    nSrc2.buffer = noiseBuf;
    nSrc2.loop = true;
    revFilter = ctx.createBiquadFilter();
    revFilter.type = 'bandpass';
    revFilter.frequency.value = 950;
    revFilter.Q.value = 1.1;
    revGain = ctx.createGain();
    revGain.gain.value = 0.0;
    nSrc2.connect(revFilter);
    revFilter.connect(revGain);
    revGain.connect(master);
    nSrc2.start();
  }

  function toggle() {
    init();
    if (!ctx) return false;
    if (ctx.state === 'suspended') ctx.resume();
    enabled = !enabled;
    master.gain.setTargetAtTime(enabled ? 0.34 : 0.0, ctx.currentTime, 0.08);
    return enabled;
  }

  // Trigger sharp capacitor-discharge igniter spark snap!
  function playIgniterSpark() {
    if (!enabled || !ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(2900, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.035);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(g);
    g.connect(master);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  // Trigger deep combustor fuel light-off whoosh!
  function playLightOffWhoosh() {
    if (!enabled || !ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.65);
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.45, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
    osc.connect(g);
    g.connect(master);
    osc.start(now);
    osc.stop(now + 0.8);
  }

  function update(n1, n2, revAmt, surgeAmt) {
    if (!enabled || !ctx) return;
    const t = ctx.currentTime;
    // N1 fan BPF ~ (n1 * 3150 / 60) * 22 blades = up to ~1155 Hz
    const f1 = Math.max(35, n1 * 52.5 * 11);
    fanOsc1.frequency.setTargetAtTime(f1, t, 0.05);
    fanOsc2.frequency.setTargetAtTime(f1 * 0.5, t, 0.05);
    fanGain.gain.setTargetAtTime(Math.min(0.16, n1 * 0.16), t, 0.06);

    // N2 core whine ~ 420 .. 2450 Hz
    coreOsc.frequency.setTargetAtTime(280 + n2 * 1950, t, 0.05);
    coreGain.gain.setTargetAtTime(Math.min(0.08, n2 * 0.085), t, 0.06);

    // Broadband exhaust roar + compressor surgethump modulation
    const surgeMod = surgeAmt > 0.05 ? (1 + 0.65 * Math.sin(performance.now() * 0.042)) : 1;
    roarFilter.frequency.setTargetAtTime((160 + n1 * 1150) * surgeMod, t, 0.05);
    roarGain.gain.setTargetAtTime(Math.min(0.55, (0.04 + Math.pow(n1, 1.6) * 0.48) * surgeMod), t, 0.06);

    // Thrust reverser aerodynamic roar
    revGain.gain.setTargetAtTime(revAmt * n1 * 0.45, t, 0.06);
  }

  return {
    toggle,
    isEnabled: () => enabled,
    playIgniterSpark,
    playLightOffWhoosh,
    update
  };
})();
