import { Vector3 } from 'three';
import { GRAVITY, RAD_TO_RPM } from '../physics/constants';
import type { Vehicle, Wheel } from '../physics/vehicle';
import { el } from './dom';

const DEG = 180 / Math.PI;
const _v = new Vector3();

/**
 * Telemetry overlay. Top view of the car with, per wheel:
 *   - the friction ellipse (how much force the tyre could make right now),
 *   - the force it IS making (arrow),
 *   - load, slip angle, slip ratio, camber at the road, strut travel.
 * Plus a g-g diagram and the drivetrain state.
 *
 * Colours: green = grip in hand, amber = near the peak, red = past the peak (sliding).
 */
export class Telemetry {
  readonly root: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private trail: [number, number][] = [];
  private dpr = 1;

  constructor(parent: HTMLElement) {
    this.canvas = el('canvas', { width: 380, height: 470, 'aria-label': 'Tyre and chassis telemetry' });
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('no 2D canvas');
    this.ctx = ctx;
    this.root = el('div.telemetry', {}, this.canvas);
    parent.append(this.root);
    this.resize();
  }

  private resize(): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = 380 * this.dpr;
    this.canvas.height = 470 * this.dpr;
    this.canvas.style.width = '380px';
    this.canvas.style.height = '470px';
  }

  show(on: boolean): void {
    this.root.hidden = !on;
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  update(v: Vehicle): void {
    const c = this.ctx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, 380, 470);
    c.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
    c.textBaseline = 'top';

    // --- Car schematic -------------------------------------------------------
    const cx = 190;
    const cy = 150;
    const sx = 70; // px per metre across
    const sz = 52; // px per metre along
    c.strokeStyle = 'rgba(255,255,255,0.18)';
    c.lineWidth = 1;
    c.strokeRect(cx - 0.86 * sx * 0.55, cy - 2.17 * sz * 0.9, 0.86 * sx * 1.1, 2.17 * sz * 1.8);
    for (const w of v.wheels) this.wheel(w, cx + w.mountLocal.x * sx, cy + w.mountLocal.z * sz);

    // --- g-g diagram -----------------------------------------------------------
    const gx = 70;
    const gy = 385;
    const gr = 52;
    c.strokeStyle = 'rgba(255,255,255,0.2)';
    for (const r of [0.5, 1]) {
      c.beginPath();
      c.arc(gx, gy, gr * r, 0, Math.PI * 2);
      c.stroke();
    }
    c.beginPath();
    c.moveTo(gx - gr, gy);
    c.lineTo(gx + gr, gy);
    c.moveTo(gx, gy - gr);
    c.lineTo(gx, gy + gr);
    c.stroke();
    const lat = v.accelLocal.x / GRAVITY;
    const lon = -v.accelLocal.z / GRAVITY;
    this.trail.push([lat, lon]);
    if (this.trail.length > 90) this.trail.shift();
    c.fillStyle = 'rgba(120,200,255,0.35)';
    for (const [a, b] of this.trail) c.fillRect(gx + a * gr - 1, gy - b * gr - 1, 2, 2);
    c.fillStyle = '#7fd6ff';
    c.beginPath();
    c.arc(gx + clampG(lat) * gr, gy - clampG(lon) * gr, 4, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.6)';
    c.fillText('g-g', gx - gr, gy - gr - 14);

    // --- Numbers -----------------------------------------------------------------
    const b = v.body;
    b.worldDirToLocal(b.velocity, _v);
    const beta = Math.atan2(-_v.x, Math.max(0.5, -_v.z)) * DEG;
    const yaw = b.worldDirToLocal(b.angularVelocity, new Vector3()).y * DEG;
    const d = v.drivetrain;
    const dl = v.wheels[0].driven ? 0 : 2;
    const rows: [string, string][] = [
      ['lat / long', `${lat.toFixed(2)} / ${lon.toFixed(2)} g`],
      ['body slip β', `${beta.toFixed(1)}°`],
      ['yaw rate', `${yaw.toFixed(0)}°/s`],
      ['steer', `${(v.controls.steer * DEG).toFixed(1)}°`],
      ['throttle', bar(d.throttleOut)],
      ['brake / hb', `${bar(v.controls.brake, 5)} ${bar(v.controls.handbrake, 5)}`],
      ['clutch', `${(d.clutchEngagement * 100).toFixed(0)}%  ${d.clutchTorque.toFixed(0)} N·m`],
      ['diff lock', `${d.diffLockTorque.toFixed(0)} N·m`],
      ['driven ω L/R', `${(v.wheels[dl].omega * RAD_TO_RPM).toFixed(0)} / ${(v.wheels[dl + 1].omega * RAD_TO_RPM).toFixed(0)} rpm`],
      ['downforce', `${v.aeroDownforce.toFixed(0)} N`],
    ];
    c.fillStyle = 'rgba(255,255,255,0.88)';
    rows.forEach(([k, val], i) => {
      c.fillStyle = 'rgba(255,255,255,0.5)';
      c.fillText(k, 138, 330 + i * 13.5);
      c.fillStyle = 'rgba(255,255,255,0.92)';
      c.fillText(val, 222, 330 + i * 13.5);
    });
  }

  private wheel(w: Wheel, x: number, y: number): void {
    const c = this.ctx;
    const f = w.forces;
    const scale = 26 / 5000; // px per N
    const usage = w.onGround ? f.usage : 0;
    const past = f.slipNorm > 1;
    const col = !w.onGround ? '#666' : past ? '#ff5a4f' : usage > 0.8 ? '#ffb547' : '#6fe08a';

    // Friction ellipse (current max force), in the wheel's frame.
    c.save();
    c.translate(x, y);
    c.rotate(-w.steerAngle);
    c.strokeStyle = 'rgba(255,255,255,0.28)';
    c.beginPath();
    c.ellipse(0, 0, Math.max(1, f.maxFy * scale), Math.max(1, f.maxFx * scale), 0, 0, Math.PI * 2);
    c.stroke();
    // Tyre outline.
    c.fillStyle = 'rgba(255,255,255,0.12)';
    c.fillRect(-5, -11, 10, 22);
    // Force arrow: +fx forward (up on screen), +fy to the right.
    if (w.onGround) {
      const ax = f.fy * scale;
      const ay = -f.fx * scale;
      c.strokeStyle = col;
      c.lineWidth = 2.5;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(ax, ay);
      c.stroke();
      c.fillStyle = col;
      c.beginPath();
      c.arc(ax, ay, 2.5, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
    c.lineWidth = 1;

    // Strut travel bar: centre = static, up = bump. Red on the bump stop.
    const a = w.axle;
    const travel = (a.staticLength - w.length) * 1000; // mm, + = bump
    const bx = x + (w.side < 0 ? -50 : 44);
    c.fillStyle = 'rgba(255,255,255,0.1)';
    c.fillRect(bx, y - 25, 6, 50);
    c.fillStyle = w.onBumpStop ? '#ff5a4f' : '#7fd6ff';
    const h = Math.max(-25, Math.min(25, travel / 4));
    c.fillRect(bx, h > 0 ? y - h : y, 6, Math.abs(h));
    // bump stop line
    const stop = Math.min(25, ((a.staticLength - a.minLength) * 1000) / 4);
    c.fillStyle = '#ff5a4f';
    c.fillRect(bx - 2, y - stop, 10, 1);

    // Numbers.
    const tx = w.side < 0 ? x - 128 : x + 56;
    const lines = [
      `${(w.load / 1000).toFixed(2)} kN`,
      `α ${(w.slipAngle * DEG).toFixed(1).padStart(5)}°`,
      `κ ${(w.slipRatio * 100).toFixed(0).padStart(4)}%`,
      `γ ${(w.camberGround * DEG).toFixed(1).padStart(5)}°`,
      `${travel >= 0 ? '+' : ''}${travel.toFixed(0)} mm`,
    ];
    c.fillStyle = col;
    c.fillText(lines[0], tx, y - 30);
    c.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 1; i < lines.length; i++) c.fillText(lines[i], tx, y - 30 + i * 13);
    // Load bar.
    c.fillStyle = col;
    c.fillRect(tx, y + 37, Math.min(70, (w.load / 7000) * 70), 3);
  }
}

function clampG(v: number): number {
  return Math.max(-1.4, Math.min(1.4, v));
}

function bar(v: number, n = 10): string {
  const k = Math.round(Math.max(0, Math.min(1, v)) * n);
  return '█'.repeat(k) + '░'.repeat(n - k);
}
