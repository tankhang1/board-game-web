// Procedural audio (Web Audio) — no audio files, no licensing.
// SFX: wooden "cộc" knocks. Music: soft pentatonic (ngũ cung) plucks + drone.
// Exposed as window.pgSound for the Dart side.
(function () {
  let ctx = null, master = null, musicBus = null;
  let enabled = true, musicOn = true, musicVol = 0.3, musicTimer = null, paused = false;

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(ctx.destination);
      musicBus = ctx.createGain();
      musicBus.gain.value = 0.9 * musicVol;
      musicBus.connect(master);
    }
    if (ctx.state === 'suspended' && enabled && !paused) ctx.resume();
    return ctx;
  }

  // Browsers only allow audio after a user gesture.
  // Capture phase: Flutter consumes pointer events on its view, so listen
  // before it does. Keep listening — iOS may re-suspend the context.
  const unlock = () => { ensure(); if (musicOn) startMusic(); };
  ['pointerdown', 'pointerup', 'touchend', 'mousedown', 'keydown'].forEach((e) =>
    window.addEventListener(e, unlock, { capture: true, passive: true }));

  function knock(t, freq, gain, len) {
    const c = ctx;
    const n = Math.floor(c.sampleRate * len);
    const buf = c.createBuffer(1, n, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 6);
    const src = c.createBufferSource();
    src.buffer = buf;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = 6;
    const body = c.createOscillator();
    body.type = 'sine'; body.frequency.setValueAtTime(freq / 2.2, t);
    body.frequency.exponentialRampToValueAtTime(freq / 3, t + len);
    const g = c.createGain(), gb = c.createGain();
    g.gain.value = gain;
    gb.gain.setValueAtTime(gain * 0.5, t);
    gb.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(bp).connect(g).connect(master);
    body.connect(gb).connect(master);
    src.start(t); body.start(t); body.stop(t + len + 0.02);
  }

  function pluck(t, freq, gain, len, bus) {
    const c = ctx;
    const o = c.createOscillator(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
    o.type = 'triangle'; o.frequency.value = freq;
    // Gentle đàn bầu-like vibrato that grows over the note.
    lfo.frequency.value = 5; lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(freq * 0.012, t + len * 0.6);
    lfo.connect(lg).connect(o.frequency);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(bus || master);
    o.start(t); lfo.start(t); o.stop(t + len + 0.05); lfo.stop(t + len + 0.05);
  }

  // Ngũ cung Bắc: C D F G A.
  const scale = [261.63, 293.66, 349.23, 392.0, 440.0];
  const note = (i) => scale[((i % 5) + 5) % 5] * Math.pow(2, Math.floor(i / 5));

  const fx = {
    place: () => knock(ctx.currentTime, 1300, 0.55, 0.09),
    tap: () => knock(ctx.currentTime, 1800, 0.3, 0.05),
    capture: () => { const t = ctx.currentTime; knock(t, 1100, 0.6, 0.1); knock(t + 0.09, 1500, 0.5, 0.09); },
    invalid: () => knock(ctx.currentTime, 380, 0.5, 0.12),
    win: () => { const t = ctx.currentTime; [0, 2, 4, 5, 7].forEach((k, i) => pluck(t + i * 0.12, note(k + 5), 0.32, 0.6)); },
    loss: () => { const t = ctx.currentTime; [4, 3, 1, 0].forEach((k, i) => pluck(t + i * 0.18, note(k), 0.28, 0.7)); },
  };

  // ---- Chill music: slow pentatonic pads + sparse soft melody, warm echo ----
  let fxChain = null;
  function chain() {
    if (fxChain) return fxChain;
    const c = ctx;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; lp.Q.value = 0.3;
    const delay = c.createDelay(2); delay.delayTime.value = 0.42;
    const fb = c.createGain(); fb.gain.value = 0.38;
    const wet = c.createGain(); wet.gain.value = 0.35;
    lp.connect(musicBus);
    lp.connect(delay); delay.connect(fb).connect(delay); delay.connect(wet).connect(musicBus);
    fxChain = lp;
    return lp;
  }

  // Soft electric-piano-ish tone: sine + quiet octave, slow attack, long tail.
  function softNote(t, freq, gain, len) {
    const c = ctx, out = chain();
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    [[1, 1], [2, 0.18]].forEach(([m, v]) => {
      const o = c.createOscillator(), og = c.createGain();
      o.type = 'sine'; o.frequency.value = freq * m; og.gain.value = v;
      o.connect(og).connect(g); o.start(t); o.stop(t + len + 0.05);
    });
    g.connect(out);
  }

  // Warm pad: detuned triangles, very slow swell.
  function pad(t, freqs, len) {
    const c = ctx, out = chain();
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.07, t + len * 0.4);
    g.gain.linearRampToValueAtTime(0.0001, t + len);
    freqs.forEach((f) => [-4, 4].forEach((cents) => {
      const o = c.createOscillator();
      o.type = 'triangle'; o.frequency.value = f; o.detune.value = cents;
      o.connect(g); o.start(t); o.stop(t + len + 0.05);
    }));
    g.connect(out);
  }

  // Progression in the pentatonic world (C D F G A): Fsus2, Dm7, Am7, Gsus — all notes in C D F G A.
  const chords = [[174.61, 261.63, 392.0], [146.83, 220.0, 261.63], [110.0, 196.0, 261.63], [98.0, 146.83, 293.66]];
  const melodyScale = [523.25, 587.33, 698.46, 783.99, 880.0]; // C5 D5 F5 G5 A5
  let bar = 0, mpos = 2;
  function startMusic() {
    if (musicTimer || !ensure() || !enabled || paused) return;
    const barLen = 6.4; // ~ 75 bpm, 2 beats of 3.2s feel — slow and airy
    let next = ctx.currentTime + 0.2;
    musicTimer = setInterval(() => {
      if (!ctx) return;
      while (next < ctx.currentTime + 2) {
        const ch = chords[bar % chords.length];
        pad(next, ch.slice(0, 3), barLen + 1.5);
        // Sparse melody: 2–4 soft notes per bar, mostly stepwise, lots of space.
        const beats = [0, 1.6, 3.2, 4.8].filter(() => Math.random() < 0.55);
        beats.forEach((b) => {
          mpos = Math.max(0, Math.min(4, mpos + [-1, -1, 0, 1, 1][Math.floor(Math.random() * 5)]));
          softNote(next + b + Math.random() * 0.08, melodyScale[mpos] / (Math.random() < 0.3 ? 2 : 1), 0.11, 2.6);
        });
        next += barLen;
        bar++;
      }
    }, 500);
  }
  function stopMusic() { clearInterval(musicTimer); musicTimer = null; }

  function apply() {
    if (!ctx) return;
    if (enabled && !paused) { ctx.resume(); if (musicOn) startMusic(); }
    else { stopMusic(); ctx.suspend(); }
  }

  window.pgSound = {
    fx(name) { if (!enabled || paused || !ensure() || ctx.state !== 'running' || !fx[name]) return; fx[name](); },
    setEnabled(on) { enabled = !!on; apply(); },
    setPaused(p) { paused = !!p; apply(); },
    state() { return { ctx: ctx ? ctx.state : 'none', enabled, paused, musicOn, musicVol, playing: !!musicTimer }; },
    // 0..1; 0 = music off. Sound effects are unaffected.
    setMusicVolume(v) {
      musicVol = Math.max(0, Math.min(1, +v || 0));
      if (musicBus) musicBus.gain.setTargetAtTime(0.9 * musicVol, ctx.currentTime, 0.08);
      musicOn = musicVol > 0;
      if (musicOn) startMusic(); else stopMusic();
    },
    setMusic(on) { musicOn = !!on; if (on) startMusic(); else stopMusic(); },
  };
})();
