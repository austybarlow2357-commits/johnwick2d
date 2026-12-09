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

  shot(kind: 'pistol' | 'smg' | 'shotgun' | 'rifle' | 'enemy' = 'pistol') {
    if (!this.ctx) return;
    // Throttle identical rapid fire so SMGs do not clip.
    if (kind === 'smg' && this.t - this.lastShotAt < 0.03) return;
    this.lastShotAt = this.t;
    switch (kind) {
      case 'pistol':
        this.burst({ dur: 0.16, gain: 0.5, freq: 1500, q: 0.7, sweepTo: 320, send: 0.5 });
        this.tone({ freq: 190, to: 60, dur: 0.12, gain: 0.35, type: 'square' });
        break;
      case 'smg':
        this.burst({ dur: 0.1, gain: 0.34, freq: 2100, q: 0.9, sweepTo: 500, send: 0.35 });
        this.tone({ freq: 240, to: 90, dur: 0.07, gain: 0.2, type: 'square' });
        break;
      case 'shotgun':
        this.burst({ dur: 0.34, gain: 0.62, freq: 900, q: 0.5, sweepTo: 160, send: 0.7 });
        this.tone({ freq: 120, to: 42, dur: 0.26, gain: 0.42, type: 'square' });
        break;
      case 'rifle':
        this.burst({ dur: 0.26, gain: 0.55, freq: 2400, q: 0.6, sweepTo: 260, send: 0.6 });
        this.tone({ freq: 150, to: 50, dur: 0.2, gain: 0.3, type: 'sawtooth' });
        break;
      case 'enemy':
        this.burst({ dur: 0.14, gain: 0.3, freq: 1250, q: 0.8, sweepTo: 380, send: 0.4 });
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

  startMusic() {
    this.init();
    if (!this.ctx || !this.musicBus || this.musicTimer !== null) return;
    this.musicBus.gain.setTargetAtTime(0.5, this.ctx.currentTime, 1.2);
    this.nextNoteTime = this.ctx.currentTime + 0.1;
    this.step = 0;
    this.musicTimer = window.setInterval(() => this.schedule(), 25);
  }

  stopMusic() {
    if (this.musicTimer !== null) window.clearInterval(this.musicTimer);
    this.musicTimer = null;
    if (this.musicBus && this.ctx) this.musicBus.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.6);
  }

  private schedule() {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    const spb = 60 / 96 / 4; // 96 bpm, 16th notes
    while (this.nextNoteTime < ctx.currentTime + 0.2) {
      this.playStep(this.step, this.nextNoteTime);
      this.nextNoteTime += spb;
      this.step = (this.step + 1) % 32;
    }
    // Bullet time: close the filter and duck.
    if (this.musicFilter) {
      this.musicFilter.frequency.setTargetAtTime(
        16000 - this.slow * 14000, ctx.currentTime, 0.08,
      );
    }
  }

  private playStep(step: number, t: number) {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    const bus = this.musicBus;

    // Kick on 1 and 3-ish.
    if (step % 8 === 0 || step === 22) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(120, t);
      o.frequency.exponentialRampToValueAtTime(38, t + 0.16);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.55, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      o.connect(g);
      g.connect(bus);
      o.start(t);
      o.stop(t + 0.3);
    }
    // Sub bass drone, minor.
    if (step % 16 === 0) {
      const notes = [55, 55, 49, 58];
      const f = notes[(Math.floor(this.step / 32) + step / 16) % notes.length];
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 240;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.2, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
      o.connect(lp);
      lp.connect(g);
      g.connect(bus);
      o.start(t);
      o.stop(t + 1.7);
    }
    // Sparse bell arp — the "continental" flavour.
    if (step % 8 === 3 || step === 19 || step === 27) {
      const scale = [440, 523.25, 587.33, 659.25, 783.99, 880];
      const f = scale[(step * 5) % scale.length];
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.075, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
      o.connect(g);
      g.connect(bus);
      const s = ctx.createGain();
      s.gain.value = 0.4;
      g.connect(s);
      if (this.reverbSend) s.connect(this.reverbSend);
      o.start(t);
      o.stop(t + 1);
    }
    // Tick hat.
    if (step % 4 === 2 && this.noise) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 7000;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.06, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      src.connect(hp);
      hp.connect(g);
      g.connect(bus);
      src.start(t);
      src.stop(t + 0.06);
    }
  }

  get ready() {
    return this.started && !!this.ctx;
  }
}