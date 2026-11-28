import type { Vehicle } from '../physics/vehicle';

/** What the engine sounds like. */
export interface EngineVoice {
  cylinders: number; // firing pulses per two revolutions
  turbo: boolean;
  /** 0 = smooth, 1 = raspy (more distortion and exhaust noise). */
  rasp: number;
}

/**
 * Car sound, synthesised live with the Web Audio API from the physics state.
 * No recordings, so there is nothing to license.
 *
 *   engine   two detuned sawtooth oscillators at the firing frequency
 *            (rpm/60 × cylinders/2) plus a half-order square for rumble,
 *            through a soft-clip waveshaper and a low-pass that opens with
 *            throttle and load; filtered noise adds the exhaust breath
 *   turbo    a whistle that rises with boost; a "psshh" blow-off on lift-off
 *   tyres    band-passed noise, louder the further the tyres are past their peak slip
 *   wind     low-passed noise growing with speed squared
 *   bumps    a short thump on wall hits
 */
export class CarAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private engineGain!: GainNode;
  private engineFilter!: BiquadFilterNode;
  private shaper!: WaveShaperNode;
  private oscA!: OscillatorNode;
  private oscB!: OscillatorNode;
  private oscSub!: OscillatorNode;
  private breathFilter!: BiquadFilterNode;
  private breathGain!: GainNode;
  private turboOsc!: OscillatorNode;
  private turboGain!: GainNode;
  private squealGain!: GainNode;
  private squealFilter!: BiquadFilterNode;
  private windGain!: GainNode;
  private noise!: AudioBuffer;
  private voice: EngineVoice = { cylinders: 4, turbo: true, rasp: 0.4 };
  private boost = 0;
  private lastThrottle = 0;
  private lastImpact = 0;
  private shaperRasp = -1;
  muted = false;

  /** Must be called from a user gesture (a click or key press) the first time. */
  start(): void {
    if (!this.ctx) this.build();
    void this.ctx?.resume();
  }

  /** Silence while paused or in the garage. */
  suspend(): void {
    void this.ctx?.suspend();
  }

  setVoice(v: EngineVoice): void {
    this.voice = v;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  private build(): void {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);

    // White noise, shared by several voices.
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noiseSource = (): AudioBufferSourceNode => {
      const s = ctx.createBufferSource();
      s.buffer = this.noise;
      s.loop = true;
      s.start();
      return s;
    };

    // Engine.
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.Q.value = 2.5;
    this.shaper = ctx.createWaveShaper();
    this.shaper.oversample = '2x';
    const pre = ctx.createGain();
    pre.gain.value = 0.5;
    this.oscA = ctx.createOscillator();
    this.oscA.type = 'sawtooth';
    this.oscB = ctx.createOscillator();
    this.oscB.type = 'sawtooth';
    this.oscB.detune.value = 9;
    this.oscSub = ctx.createOscillator();
    this.oscSub.type = 'square';
    const subGain = ctx.createGain();
    subGain.gain.value = 0.35;
    this.oscA.connect(pre);
    this.oscB.connect(pre);
    this.oscSub.connect(subGain).connect(pre);
    pre.connect(this.shaper).connect(this.engineFilter).connect(this.engineGain).connect(this.master);
    for (const o of [this.oscA, this.oscB, this.oscSub]) o.start();

    // Exhaust breath: noise band-passed around the firing harmonics.
    this.breathFilter = ctx.createBiquadFilter();
    this.breathFilter.type = 'bandpass';
    this.breathFilter.Q.value = 1.2;
    this.breathGain = ctx.createGain();
    this.breathGain.gain.value = 0;
    noiseSource().connect(this.breathFilter).connect(this.breathGain).connect(this.master);

    // Turbo whistle.
    this.turboOsc = ctx.createOscillator();
    this.turboOsc.type = 'sine';
    this.turboGain = ctx.createGain();
    this.turboGain.gain.value = 0;
    this.turboOsc.connect(this.turboGain).connect(this.master);
    this.turboOsc.start();

    // Tyre squeal.
    this.squealFilter = ctx.createBiquadFilter();
    this.squealFilter.type = 'bandpass';
    this.squealFilter.frequency.value = 1350;
    this.squealFilter.Q.value = 9;
    this.squealGain = ctx.createGain();
    this.squealGain.gain.value = 0;
    noiseSource().connect(this.squealFilter).connect(this.squealGain).connect(this.master);

    // Wind.
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 500;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    noiseSource().connect(windFilter).connect(this.windGain).connect(this.master);
  }

  /** Soft clipping: more rasp = harder clipping = more harmonics. */
  private setRasp(rasp: number): void {
    const k = Math.round(rasp * 20) / 20;
    if (k === this.shaperRasp) return;
    this.shaperRasp = k;
    const n = 1024;
    const curve = new Float32Array(n);
    const drive = 1 + k * 8;
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * drive) / Math.tanh(drive);
    }
    this.shaper.curve = curve;
  }

  /** Call every frame while driving. */
  update(v: Vehicle, dt: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const d = v.drivetrain;
    const rpm = Math.max(d.engine.idleRpm * 0.8, d.rpm);
    const throttle = d.throttleOut;
    const load = Math.max(0, Math.min(1, d.engineTorque / 300));
    const voice = this.voice;
    const fire = (rpm / 60) * (voice.cylinders / 2);
    const smooth = 0.03;

    // Engine pitch and tone.
    this.oscA.frequency.setTargetAtTime(fire, t, smooth);
    this.oscB.frequency.setTargetAtTime(fire * 1.002, t, smooth);
    this.oscSub.frequency.setTargetAtTime(fire / 2, t, smooth);
    this.setRasp(voice.rasp * (0.4 + 0.6 * throttle));
    const cutoff = 250 + fire * (2.2 + 3 * throttle) + load * 900;
    this.engineFilter.frequency.setTargetAtTime(Math.min(9000, cutoff), t, smooth);
    let level = 0.16 + 0.22 * throttle + 0.06 * (rpm / d.engine.redlineRpm);
    if (d.shifting) level *= 0.45; // the dip of a gear change
    this.engineGain.gain.setTargetAtTime(level, t, 0.04);
    this.breathFilter.frequency.setTargetAtTime(fire * 3, t, smooth);
    this.breathGain.gain.setTargetAtTime((0.04 + 0.12 * throttle) * (0.5 + voice.rasp), t, 0.05);

    // Turbo: boost spools up with load and rpm, with lag.
    if (voice.turbo) {
      const target = throttle > 0.3 ? Math.min(1, (rpm - 1800) / 3500) * throttle : 0;
      this.boost += (target - this.boost) * Math.min(1, dt * (target > this.boost ? 1.8 : 6));
      this.turboOsc.frequency.setTargetAtTime(2200 + this.boost * 5200, t, 0.05);
      this.turboGain.gain.setTargetAtTime(this.boost * 0.025, t, 0.05);
      // Blow-off valve: a sharp lift with boost built up.
      if (this.lastThrottle - throttle > 0.5 && this.boost > 0.35) this.burst(0.25 * this.boost, 'highpass', 2500, 0.35);
    }
    this.lastThrottle = throttle;

    // Tyres: how far past the peak the most-slipping tyre is, at speed.
    let slip = 0;
    for (const w of v.wheels) if (w.onGround) slip = Math.max(slip, w.forces.slipNorm);
    const squeal = Math.max(0, Math.min(1, (slip - 0.9) / 1.2)) * Math.min(1, v.speed / 6);
    this.squealGain.gain.setTargetAtTime(squeal * 0.18, t, 0.05);
    this.squealFilter.frequency.setTargetAtTime(1100 + squeal * 700, t, 0.1);

    // Wind.
    const sp = v.speed;
    this.windGain.gain.setTargetAtTime(Math.min(0.25, sp * sp * 0.00006), t, 0.2);

    // Wall hits.
    if (v.wallImpact > 2 && v.time - this.lastImpact > 0.25) {
      this.lastImpact = v.time;
      this.burst(Math.min(0.6, v.wallImpact * 0.06), 'lowpass', 300, 0.25);
    }
  }

  /** A short filtered noise burst (blow-off, impact). */
  private burst(gain: number, type: BiquadFilterType, freq: number, length: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + length);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random());
    s.stop(t + length + 0.05);
  }
}
