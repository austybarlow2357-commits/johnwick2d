/**
 * Everything you hear is synthesised at runtime: no audio files.
 * Gunshots are filtered noise bursts + a body click, sent through a generated
 * convolution reverb so the room has size. Music is a scheduled dark pulse.
 */

type Ctx = AudioContext;

export class Audio {
  ctx: Ctx | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private musicFilter: BiquadFilterNode | null = null;

  muted = false;
  volume = 0.85;
  started = false;
  private lastShotAt = 0;

  /** 0 = normal, 1 = full bullet time. Ducking + lowpass follow this. */
  slow = 0;

  init() {
    if (this.ctx) return;
    const AC: typeof AudioContext =
      (window as unknown as { AudioContext: typeof AudioContext }).AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume;
    master.connect(ctx.destination);
    this.master = master;

    const sfx = ctx.createGain();
    sfx.gain.value = 0.9;
    sfx.connect(master);
    this.sfxBus = sfx;

    const musicBus = ctx.createGain();
    musicBus.gain.value = 0.0001;
    const musicFilter = ctx.createBiquadFilter();
    musicFilter.type = 'lowpass';
    musicFilter.frequency.value = 16000;
    musicBus.connect(musicFilter);
    musicFilter.connect(master);
    this.musicBus = musicBus;
    this.musicFilter = musicFilter;

    // Generated plate-ish reverb.
    const len = Math.floor(ctx.sampleRate * 1.7);
    const imp = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = imp.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.6) * (1 - t * 0.2);
      }
    }
    const conv = ctx.createConvolver();
    conv.buffer = imp;
    const send = ctx.createGain();
    send.gain.value = 0.5;
    send.connect(conv);
    conv.connect(master);
    this.reverbSend = send;

    // White noise buffer used by most percussive sounds.
    const nlen = Math.floor(ctx.sampleRate * 1.2);
    const nb = ctx.createBuffer(1, nlen, ctx.sampleRate);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nlen; i++) nd[i] = Math.random() * 2 - 1;
    this.noise = nb;

    // The ambience bed: a looping noise source behind one filter whose voice
    // changes with the biome — room tone, rain hiss, concrete rumble.
    const ambBus = ctx.createGain();
    ambBus.gain.value = 0.0001;
    const ambFilter = ctx.createBiquadFilter();
    ambFilter.type = 'lowpass';
    ambFilter.frequency.value = 420;
    ambFilter.Q.value = 0.5;
    const ambSrc = ctx.createBufferSource();
    ambSrc.buffer = nb;
    ambSrc.loop = true;
    ambSrc.connect(ambFilter);
    ambFilter.connect(ambBus);
    ambBus.connect(master);
    ambSrc.start();
    this.ambBus = ambBus;
    this.ambFilter = ambFilter;
  }

  resume() {
    this.init();
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.05);
    }
  }

  private get t() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  // ---- primitives ----------------------------------------------------------

  private burst(opts: {
    dur: number; gain: number; type?: BiquadFilterType; freq: number; q?: number;
    send?: number; sweepTo?: number; delay?: number;
  }) {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus || !this.noise) return;
    const t0 = this.t + (opts.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.5;
    const f = ctx.createBiquadFilter();
    f.type = opts.type ?? 'bandpass';
    f.frequency.value = opts.freq;
    f.Q.value = opts.q ?? 1;
    if (opts.sweepTo) {
      f.frequency.setValueAtTime(opts.freq, t0);
      f.frequency.exponentialRampToValueAtTime(Math.max(60, opts.sweepTo), t0 + opts.dur);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, opts.gain), t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.sfxBus);
    if (this.reverbSend && opts.send) {
      const s = ctx.createGain();
      s.gain.value = opts.send;
      g.connect(s);
      s.connect(this.reverbSend);
    }
    src.start(t0);
    src.stop(t0 + opts.dur + 0.05);
  }

  private tone(opts: {
    freq: number; to?: number; dur: number; gain: number; type?: OscillatorType;
    send?: number; delay?: number;
  }) {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus) return;
    const t0 = this.t + (opts.delay ?? 0);
    const o = ctx.createOscillator();
    o.type = opts.type ?? 'sine';
    o.frequency.setValueAtTime(opts.freq, t0);
    if (opts.to) o.frequency.exponentialRampToValueAtTime(Math.max(20, opts.to), t0 + opts.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, opts.gain), t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);
    o.connect(g);
    g.connect(this.sfxBus);
    if (this.reverbSend && opts.send) {
      const s = ctx.createGain();
      s.gain.value = opts.send;
      g.connect(s);
      s.connect(this.reverbSend);
    }
    o.start(t0);
    o.stop(t0 + opts.dur + 0.05);
  }

  // ---- game sounds ---------------------------------------------------------

  shot(kind: 'pistol' | 'smg' | 'shotgun' | 'rifle' | 'enemy' = 'pistol', suppressed = false) {
    if (!this.ctx) return;
    // Throttle identical rapid fire so SMGs do not clip.
    if (kind === 'smg' && this.t - this.lastShotAt < 0.03) return;
    this.lastShotAt = this.t;
    // A shot is three things: the crack of the supersonic shockwave, the body of
    // the note in the room, and the boom in the chest. The suppressor kills the
    // first and halves the others — that is why a supp gun feels quiet, not weak.
    const k = suppressed ? 0.55 : 1;
    const f = suppressed ? 0.62 : 1;
    switch (kind) {
      case 'pistol':
        if (!suppressed) this.burst({ dur: 0.03, gain: 0.3, type: 'highpass', freq: 3800, send: 0.2 });
        this.burst({ dur: 0.15, gain: 0.46 * k, freq: 1200 * f, q: 0.7, sweepTo: 300 * f, send: 0.5 });
        this.tone({ freq: 130 * f, to: 46, dur: 0.16, gain: 0.34 * k, type: 'sine' });
        this.burst({ dur: 0.025, gain: 0.07, freq: 2600, q: 6, delay: 0.045 });
        break;
      case 'smg':
        if (!suppressed) this.burst({ dur: 0.022, gain: 0.2, type: 'highpass', freq: 4200, send: 0.15 });
        this.burst({ dur: 0.09, gain: 0.3 * k, freq: 1700 * f, q: 0.9, sweepTo: 480 * f, send: 0.3 });
        this.tone({ freq: 170 * f, to: 70, dur: 0.07, gain: 0.16 * k, type: 'sine' });
        break;
      case 'shotgun':
        if (!suppressed) this.burst({ dur: 0.05, gain: 0.34, type: 'highpass', freq: 2800, send: 0.3 });
        this.burst({ dur: 0.32, gain: 0.6 * k, freq: 800 * f, q: 0.5, sweepTo: 150 * f, send: 0.75 });
        this.tone({ freq: 95 * f, to: 32, dur: 0.3, gain: 0.44 * k, type: 'sine' });
        this.burst({ dur: 0.03, gain: 0.08, freq: 2200, q: 6, delay: 0.06 });
        break;
      case 'rifle':
        if (!suppressed) this.burst({ dur: 0.035, gain: 0.3, type: 'highpass', freq: 4800, send: 0.25 });
        this.burst({ dur: 0.22, gain: 0.5 * k, freq: 2100 * f, q: 0.6, sweepTo: 260 * f, send: 0.6 });
        this.tone({ freq: 120 * f, to: 42, dur: 0.22, gain: 0.32 * k, type: 'sine' });
        this.burst({ dur: 0.025, gain: 0.07, freq: 2400, q: 6, delay: 0.05 });
        break;
      case 'enemy':
        this.burst({ dur: 0.13, gain: 0.26 * k, freq: 950 * f, q: 0.8, sweepTo: 300 * f, send: 0.35 });
        this.tone({ freq: 100 * f, to: 44, dur: 0.12, gain: 0.18 * k, type: 'sine' });
        break;
    }
  }

  dry() {
    this.burst({ dur: 0.05, gain: 0.16, freq: 3200, q: 3 });
  }

  reload(out: boolean) {
    this.burst({ dur: 0.06, gain: 0.2, freq: out ? 2600 : 1700, q: 4, delay: out ? 0 : 0.12 });
    this.tone({ freq: out ? 700 : 420, dur: 0.05, gain: 0.12, type: 'square', delay: out ? 0 : 0.12 });
  }

  shellPing() {
    this.burst({ dur: 0.07, gain: 0.09, freq: 4200 + Math.random() * 1800, q: 8, send: 0.3 });
  }

  hit() {
    this.burst({ dur: 0.08, gain: 0.26, freq: 700, q: 1.2, sweepTo: 200 });
    this.tone({ freq: 300, to: 120, dur: 0.07, gain: 0.14, type: 'triangle' });
  }

  kill() {
    this.burst({ dur: 0.22, gain: 0.34, freq: 420, q: 0.8, sweepTo: 90, send: 0.4 });
    this.tone({ freq: 160, to: 48, dur: 0.24, gain: 0.22, type: 'sine' });
  }

  melee() {
    this.burst({ dur: 0.16, gain: 0.3, freq: 900, q: 0.9, sweepTo: 2600 });
    this.tone({ freq: 420, to: 900, dur: 0.1, gain: 0.12, type: 'triangle' });
  }

  dash() {
    this.burst({ dur: 0.24, gain: 0.22, freq: 500, q: 0.6, sweepTo: 2400 });
  }

  hurt() {
    this.burst({ dur: 0.3, gain: 0.34, freq: 260, q: 0.7, sweepTo: 90, send: 0.3 });
    this.tone({ freq: 110, to: 55, dur: 0.3, gain: 0.24, type: 'sawtooth' });
  }

  glass() {
    for (let i = 0; i < 7; i++) {
      this.burst({
        dur: 0.12, gain: 0.12, freq: 3000 + Math.random() * 4000, q: 6,
        delay: Math.random() * 0.14, send: 0.35,
      });
    }
  }

  explosion() {
    this.burst({ dur: 0.7, gain: 0.6, freq: 700, q: 0.4, sweepTo: 60, send: 0.8 });
    this.tone({ freq: 90, to: 32, dur: 0.6, gain: 0.4, type: 'sine' });
  }

  bark() {
    this.tone({ freq: 620, to: 300, dur: 0.09, gain: 0.2, type: 'square' });
    this.tone({ freq: 520, to: 260, dur: 0.09, gain: 0.16, type: 'square', delay: 0.13 });
  }

  coin() {
    this.tone({ freq: 1180, dur: 0.07, gain: 0.12, type: 'triangle' });
    this.tone({ freq: 1760, dur: 0.1, gain: 0.1, type: 'triangle', delay: 0.06 });
  }

  /** The multi-kill chime: a two-note rise that climbs with the streak. */
  streak(n: number) {
    const base = 560 * Math.pow(1.13, Math.min(n - 2, 6));
    this.tone({ freq: base, dur: 0.08, gain: 0.13, type: 'triangle', send: 0.3 });
    this.tone({ freq: base * 1.5, dur: 0.12, gain: 0.11, type: 'triangle', send: 0.4, delay: 0.07 });
  }

  /** The trophy fanfare: three bright rising notes. */
  achievement() {
    [880, 1108.7, 1318.5].forEach((f, i) =>
      this.tone({ freq: f, dur: 0.16, gain: 0.12, type: 'triangle', send: 0.45, delay: i * 0.09 }),
    );
  }

  /** The mop swing: a wet woosh. */
  mop() {
    this.burst({ dur: 0.34, gain: 0.4, freq: 900, q: 0.7, sweepTo: 180, send: 0.5 });
    this.tone({ freq: 240, to: 90, dur: 0.3, gain: 0.22, type: 'sawtooth' });
  }

  /** You hit the wall. The room feels it. */
  thud() {
    this.tone({ freq: 120, to: 40, dur: 0.28, gain: 0.5, type: 'sine' });
    this.burst({ dur: 0.2, gain: 0.3, freq: 500, q: 0.5, sweepTo: 90 });
  }

  clear() {
    [523, 659, 784, 1046].forEach((f, i) =>
      this.tone({ freq: f, dur: 0.5, gain: 0.14, type: 'triangle', send: 0.5, delay: i * 0.09 }),
    );
  }

  boss() {
    this.tone({ freq: 70, to: 34, dur: 1.6, gain: 0.5, type: 'sawtooth', send: 0.6 });
    this.burst({ dur: 1.2, gain: 0.3, freq: 300, q: 0.4, sweepTo: 60, send: 0.6 });
  }

  ui(up = true) {
    this.tone({ freq: up ? 660 : 440, to: up ? 990 : 330, dur: 0.1, gain: 0.12, type: 'triangle' });
  }

  death() {
    this.tone({ freq: 220, to: 40, dur: 1.4, gain: 0.4, type: 'sawtooth', send: 0.7 });
    this.burst({ dur: 1.0, gain: 0.24, freq: 500, q: 0.4, sweepTo: 60, send: 0.7 });
  }

  // ---- music ---------------------------------------------------------------

  private musicTimer: number | null = null;
  private nextNoteTime = 0;
  private step = 0;
  musicOn = true;
  /** The ambience bed: the city, audible from outside, whatever the score says. */
  private ambBus: GainNode | null = null;
  private ambFilter: BiquadFilterNode | null = null;
  private ambienceOn = false;
  private ambGain = 0.045;
  /** Which city the ear is in; setBiome keeps this honest. */
  ambienceId = 'continental';
  /** 0 = alone in the room, 1 = the room is fighting. Drives the combat layer. */
  private intensity = 0.25;
  private intensityTarget = 0.25;
  /** 0..1 how close the suit is to gone: quickens the heartbeat, nothing else. */
  private danger = 0;

  setIntensity(v: number) {
    this.intensityTarget = Math.max(0, Math.min(1, v));
  }

  /** Called by the game while the room is live: 1 − hp/maxHp. */
  setDanger(v: number) {
    this.danger = Math.max(0, Math.min(1, v));
  }

  private spb() {
    return 60 / this.bpm / 4; // sixteenth notes; tempo is part of the biome's voice
  }

  /** Per-biome musical colour: [transpose in semitones, bpm]. */
  private biomeTranspose = 0;
  private bpm = 76;

  setBiome(id: string) {
    const table: Record<string, [number, number]> = {
      continental: [0, 76], // home: the D-minor score as written
      osaka: [3, 84],       // neon night: up a minor third, faster
      berlin: [-2, 70],     // concrete: down a tone, slower, heavier
      paris: [5, 78],       // left bank: up a fourth, romantic
      venice: [7, 72],      // the canals: up a fifth, slow, and cold
      sands: [4, 66],       // the caravanserai: down and slow, heat haze
    };
    const v = table[id] ?? table.continental;
    this.biomeTranspose = v[0];
    this.bpm = v[1];
    // What the city sounds like from outside: [filter type, frequency, gain].
    const bed: Record<string, [BiquadFilterType, number, number]> = {
      continental: ['lowpass', 420, 0.045], // hotel room tone
      osaka: ['bandpass', 1800, 0.075],     // rain hiss over the neon
      berlin: ['lowpass', 240, 0.07],       // concrete rumble
      paris: ['bandpass', 700, 0.045],      // street murmur
      venice: ['lowpass', 260, 0.032],      // snow muffles the canals
      sands: ['bandpass', 520, 0.055],      // sand hisses through the colonnade
    };
    const b = bed[id] ?? bed.continental;
    this.ambienceId = id;
    this.ambGain = b[2];
    if (this.ctx && this.ambFilter && this.ambBus) {
      const t = this.ctx.currentTime;
      this.ambFilter.type = b[0];
      this.ambFilter.frequency.setTargetAtTime(b[1], t, 0.8);
      this.ambFilter.Q.value = b[0] === 'bandpass' ? 0.8 : 0.5;
      if (this.ambienceOn) this.ambBus.gain.setTargetAtTime(b[2], t, 1.2);
    }
  }

  /** Transpose a note frequency by the current biome's offset. */
  private tf(f: number) {
    return f * Math.pow(2, this.biomeTranspose / 12);
  }

  startMusic() {
    this.init();
    if (!this.ctx || !this.musicBus || this.musicTimer !== null) return;
    this.musicBus.gain.setTargetAtTime(0.5, this.ctx.currentTime, 1.2);
    // The city comes up with the score.
    this.ambienceOn = true;
    if (this.ambBus) this.ambBus.gain.setTargetAtTime(this.ambGain, this.ctx.currentTime, 1.4);
    this.nextNoteTime = this.ctx.currentTime + 0.1;
    this.step = 0;
    this.musicTimer = window.setInterval(() => this.schedule(), 25);
  }

  stopMusic() {
    if (this.musicTimer !== null) window.clearInterval(this.musicTimer);
    this.musicTimer = null;
    if (this.musicBus && this.ctx) this.musicBus.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.6);
    this.ambienceOn = false;
    if (this.ambBus && this.ctx) this.ambBus.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.8);
  }

  private schedule() {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    const spb = this.spb();
    while (this.nextNoteTime < ctx.currentTime + 0.2) {
      this.playStep(this.step, this.nextNoteTime);
      this.nextNoteTime += spb;
      this.step = (this.step + 1) % 32;
    }
    // Combat swells in and out slowly; a hard switch would read as a glitch.
    this.intensity += (this.intensityTarget - this.intensity) * 0.04;
    // Bullet time: close the filter and duck.
    if (this.musicFilter) {
      this.musicFilter.frequency.setTargetAtTime(
        16000 - this.slow * 14000, ctx.currentTime, 0.08,
      );
    }
  }

  // ---------------------------------------------------------------------------
  // the score. John Wick's music is not chiptune: it is a sparse minor piano
  // ostinato over a slow string pad and a heartbeat. Three layers, and the
  // third one only exists while the room is actually fighting.
  // ---------------------------------------------------------------------------
  private static readonly NOTES: Record<string, number> = {
    D2: 73.42, A2: 110, Bb2: 116.54, D3: 146.83, F3: 174.61, G3: 196,
    A3: 220, Bb3: 233.08, C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23,
  };

  private playStep(step: number, t: number) {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    const bus = this.musicBus;
    const N = Audio.NOTES;
    const bar = step >= 16 ? 1 : 0;
    const s = step % 16;
    const inten = this.intensity;

    // --- the theme: six notes a bar, minor, repeating, never resolving.
    const M1: [number, string][] = [[0, 'D3'], [3, 'A3'], [6, 'D4'], [8, 'F4'], [11, 'E4'], [14, 'A3']];
    const M2: [number, string][] = [[0, 'Bb2'], [3, 'F3'], [6, 'Bb3'], [8, 'D4'], [11, 'C4'], [14, 'G3']];
    const note = (bar ? M2 : M1).find((n) => n[0] === s);
    if (note) this.piano(this.tf(N[note[1]]), t, 0.2);

    // --- string pad: one chord per bar, slow attack, long reverb tail.
    if (s === 0) {
      const chord = bar ? [N.Bb2, N.F3, N.D4] : [N.D3, N.F3, N.A3];
      const dur = 16 * this.spb();
      for (const freq of chord) {
        for (const det of [-6, 6]) {
          const o = ctx.createOscillator();
          o.type = 'sawtooth';
          o.frequency.value = this.tf(freq);
          o.detune.value = det;
          const lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.value = 640;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(0.035, t + 1.1);
          g.gain.setTargetAtTime(0.0001, t + dur * 0.8, 0.5);
          o.connect(lp);
          lp.connect(g);
          g.connect(bus);
          if (this.reverbSend) {
            const w = ctx.createGain();
            w.gain.value = 0.5;
            g.connect(w);
            w.connect(this.reverbSend);
          }
          o.start(t);
          o.stop(t + dur + 1.4);
        }
      }
      // The heartbeat. Two thumps, like a man counting his own pulse. A
      // nearly-gone suit makes it race: faster, and the second thump louder.
      this.thump(t, 0.38);
      const gap = this.spb() * (4 - this.danger * 1.6);
      this.thump(t + Math.max(this.spb() * 2, gap), 0.22 + this.danger * 0.2);
    }

    // --- combat layer: rim taps and low plucks, only while blood is in play.
    if (inten > 0.35) {
      if (s % 4 === 2 && this.noise) {
        const src = ctx.createBufferSource();
        src.buffer = this.noise;
        src.playbackRate.value = 1.4;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 2600;
        bp.Q.value = 3;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.05 * inten, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
        src.connect(bp);
        bp.connect(g);
        g.connect(bus);
        src.start(t);
        src.stop(t + 0.06);
      }
      if (s === 4 || s === 12) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(this.tf(s === 4 ? N.D2 : N.A2), t);
        o.frequency.exponentialRampToValueAtTime(36, t + 0.3);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.17 * inten, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
        o.connect(g);
        g.connect(bus);
        o.start(t);
        o.stop(t + 0.36);
      }
    }
  }

  /** One chest thump. The pulse of the whole score. */
  private thump(t: number, gain: number) {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(62, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g);
    g.connect(this.musicBus);
    o.start(t);
    o.stop(t + 0.32);
  }

  /**
   * A felt piano: additive partials with independent decays, a hammer click at
   * the front, and a lowpass so it sounds like wool hammers, not a sine wave.
   */
  private piano(f: number, t: number, gain: number) {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    lp.connect(this.musicBus);
    if (this.reverbSend) {
      const w = ctx.createGain();
      w.gain.value = 0.45;
      lp.connect(w);
      w.connect(this.reverbSend);
    }
    const partials: [number, number, number][] = [
      [1, 1, 1.5], [2, 0.4, 0.9], [3, 0.14, 0.55], [4.1, 0.06, 0.35],
    ];
    for (const [mult, amp, dur] of partials) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f * mult;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain * amp, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      g.connect(lp);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
    if (this.noise) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 4000;
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain * 0.25, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.02);
      src.connect(hp);
      hp.connect(g);
      g.connect(lp);
      src.start(t);
      src.stop(t + 0.03);
    }
  }

  get ready() {
    return this.started && !!this.ctx;
  }
}