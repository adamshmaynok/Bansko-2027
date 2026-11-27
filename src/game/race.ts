import { Quaternion, Vector3 } from 'three';
import type { Track } from '../track/track';

export type RaceMode = 'practice' | 'race';

/** One recorded lap for the ghost car: pose samples at a fixed rate. */
export interface GhostLap {
  time: number;
  label: string; // which setup drove it
  frames: Float32Array; // x y z qx qy qz qw per sample
}

const GHOST_HZ = 20;
const STRIDE = 7;

/**
 * Lap timing with three checkpoints (so reversing over the line is not a
 * lap), a 3-lap race with a countdown, and a ghost of your best lap.
 * The ghost survives trips to the garage, so you can race your old setup.
 */
export class LapTimer {
  readonly totalLaps = 3;
  mode: RaceMode = 'practice';
  phase: 'countdown' | 'running' | 'finished' = 'running';
  countdown = 0;
  lap = 0; // laps started (0 = on the out lap in practice)
  lapTime = 0;
  raceTime = 0;
  lastLap: number | null = null;
  bestLap: number | null = null;
  laps: number[] = [];
  invalidMessage = 0; // seconds to show "missed checkpoint"
  ghost: GhostLap | null = null;
  ghostTime = 0;
  lastLapDelta: number | null = null;

  private lastS = 0;
  private checkpoint = 0;
  private recording: number[] = [];
  private recordClock = 0;
  private setupLabel = '';

  constructor(private readonly track: Track) {}

  start(mode: RaceMode, startS: number, setupLabel: string): void {
    this.mode = mode;
    this.setupLabel = setupLabel;
    this.lap = mode === 'race' ? 1 : 0;
    this.lapTime = this.raceTime = 0;
    this.lastLap = null;
    this.laps = [];
    this.checkpoint = 0;
    this.lastS = startS;
    this.recording = [];
    this.recordClock = 0;
    this.ghostTime = 0;
    this.lastLapDelta = null;
    this.phase = mode === 'race' ? 'countdown' : 'running';
    this.countdown = mode === 'race' ? 3.5 : 0;
  }

  get timing(): boolean {
    return this.phase === 'running' && this.lap > 0;
  }

  /** Call once per physics step. Returns true while the car must be held at the line. */
  update(dt: number, s: number, pos: Vector3, rot: Quaternion): boolean {
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.phase = 'running';
        this.countdown = 0;
      }
      this.lastS = s;
      return true;
    }
    if (this.invalidMessage > 0) this.invalidMessage -= dt;
    const L = this.track.length;
    if (this.timing) {
      this.lapTime += dt;
      if (this.mode === 'race') this.raceTime += dt;
      this.ghostTime += dt;
      this.record(dt, pos, rot);
    }
    if (this.phase === 'finished') return false;

    // Checkpoints at ¼, ½ and ¾ of the lap, in order.
    const next = ((this.checkpoint + 1) * L) / 4;
    if (this.checkpoint < 3 && this.lastS < next && s >= next && s - this.lastS < 50) this.checkpoint++;

    // Crossing the line forwards: s wraps from near L to near 0.
    const crossed = this.lastS > L - 40 && s < 40;
    if (crossed) this.crossLine();
    this.lastS = s;
    return false;
  }

  private crossLine(): void {
    if (this.lap === 0) {
      // Practice out-lap: the first crossing starts lap 1.
      this.lap = 1;
      this.resetLap();
      return;
    }
    if (this.checkpoint < 3) {
      this.invalidMessage = 2.5;
      this.resetLap();
      return;
    }
    const t = this.lapTime;
    this.laps.push(t);
    this.lastLapDelta = this.bestLap === null ? null : t - this.bestLap;
    this.lastLap = t;
    if (this.bestLap === null || t < this.bestLap) {
      this.bestLap = t;
      this.ghost = { time: t, label: this.setupLabel, frames: new Float32Array(this.recording) };
    }
    if (this.mode === 'race' && this.lap >= this.totalLaps) {
      this.phase = 'finished';
      return;
    }
    this.lap++;
    this.resetLap();
  }

  private resetLap(): void {
    this.lapTime = 0;
    this.ghostTime = 0;
    this.checkpoint = 0;
    this.recording = [];
    this.recordClock = 0;
  }

  private record(dt: number, p: Vector3, q: Quaternion): void {
    this.recordClock -= dt;
    if (this.recordClock > 0) return;
    this.recordClock += 1 / GHOST_HZ;
    this.recording.push(p.x, p.y, p.z, q.x, q.y, q.z, q.w);
  }

  /** Interpolated ghost pose at the current lap time. False when there is none. */
  ghostPose(pos: Vector3, rot: Quaternion): boolean {
    const g = this.ghost;
    if (!g || !this.timing) return false;
    const n = g.frames.length / STRIDE;
    const f = this.ghostTime * GHOST_HZ;
    const i = Math.floor(f);
    if (i >= n - 1) return false;
    const k = f - i;
    const a = i * STRIDE;
    const b = a + STRIDE;
    const F = g.frames;
    pos.set(F[a] + (F[b] - F[a]) * k, F[a + 1] + (F[b + 1] - F[a + 1]) * k, F[a + 2] + (F[b + 2] - F[a + 2]) * k);
    rot.set(F[a + 3], F[a + 4], F[a + 5], F[a + 6]).slerp(_q.set(F[b + 3], F[b + 4], F[b + 5], F[b + 6]), k);
    return true;
  }
}

const _q = new Quaternion();

export function formatTime(t: number | null): string {
  if (t === null || !isFinite(t)) return '–:––.–––';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}
