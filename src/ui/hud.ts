import { formatTime, type LapTimer } from '../game/race';
import type { Vehicle } from '../physics/vehicle';
import { el } from './dom';

/** Driving HUD: lap timing, speed, gear, rev bar and status chips. */
export class Hud {
  readonly root: HTMLElement;
  private lapBox = el('div.hud-lap');
  private center = el('div.hud-center', { 'aria-live': 'polite' });
  private speed = el('span.speed-num');
  private gear = el('span.gear');
  private revFill = el('div.rev-fill');
  private rpmText = el('span.rpm-num');
  private chips = el('div.chips');
  private help = el('div.keys');

  constructor(parent: HTMLElement, private readonly trackName: string) {
    const revBar = el('div.rev-bar', {}, this.revFill, el('div.rev-red'));
    const dash = el(
      'div.dash',
      {},
      el('div.dash-row', {}, this.speed, el('span.unit', {}, 'km/h'), this.gear),
      revBar,
      el('div.dash-row.small', {}, this.rpmText, this.chips),
    );
    this.help.append(
      ...[
        ['W / ↑', 'throttle'], ['S / ↓', 'brake (hold to reverse)'], ['A D / ← →', 'steer'], ['Space', 'handbrake'],
        ['E / Q', 'shift up / down'], ['M', 'auto / manual'], ['H', 'steering help'], ['V', 'traction control'], ['N', 'sound on / off'], ['T', 'telemetry'],
        ['C', 'camera'], ['R', 'reset car'], ['G', 'garage'], ['Esc', 'pause'],
      ].map(([k, d]) => el('div', {}, el('kbd', {}, k), ` ${d}`)),
    );
    this.root = el('div.hud', {}, this.lapBox, this.center, dash, this.help);
    parent.append(this.root);
  }

  show(on: boolean): void {
    this.root.hidden = !on;
  }

  update(v: Vehicle, timer: LapTimer, opts: { steeringHelp: boolean; tractionControl: boolean; tcActive: boolean; camera: string; muted?: boolean }): void {
    const d = v.drivetrain;
    const kmh = Math.abs(v.forwardSpeed) * 3.6;
    this.speed.textContent = kmh.toFixed(0);
    this.gear.textContent = d.shifting ? '–' : d.gear === -1 ? 'R' : d.gear === 0 ? 'N' : String(d.gear);
    const rpm = d.rpm;
    this.revFill.style.width = `${Math.min(100, (rpm / 8500) * 100)}%`;
    this.revFill.dataset.shift = String(rpm > d.gearbox.upshiftRpm - 300);
    this.rpmText.textContent = `${rpm.toFixed(0).padStart(4, ' ')} rpm`;
    const chips = [
      el('span.chip-s', {}, d.automatic ? 'Auto' : 'Manual'),
      el('span.chip-s', {}, opts.steeringHelp ? 'Steer help' : 'Raw steer'),
      el(opts.tcActive ? 'span.chip-s.warn' : 'span.chip-s', {}, opts.tractionControl ? 'TC' : 'TC off'),
      el('span.chip-s', {}, opts.camera),
    ];
    if (opts.muted) chips.push(el('span.chip-s', {}, 'Muted'));
    if (d.limiter) chips.push(el('span.chip-s.warn', {}, 'Limiter'));
    this.chips.replaceChildren(...chips);

    // Lap panel.
    const lapLabel = timer.mode === 'race' ? `Lap ${Math.min(timer.lap, timer.totalLaps)} / ${timer.totalLaps}` : timer.lap === 0 ? 'Out lap' : `Lap ${timer.lap}`;
    const delta = timer.lastLapDelta;
    const lapNodes = [
      el('div.lap-mode', {}, timer.mode === 'race' ? '3-lap race' : 'Practice', ` · ${this.trackName}`),
      el('div.lap-title', {}, lapLabel),
      el('div.lap-now', {}, timer.timing ? formatTime(timer.lapTime) : formatTime(null)),
      el('dl', {},
        el('dt', {}, 'Last'), el('dd', {}, formatTime(timer.lastLap), delta === null ? '' : el(`span.${delta <= 0 ? 'good' : 'bad'}`, {}, ` ${delta <= 0 ? '' : '+'}${delta.toFixed(3)}`)),
        el('dt', {}, 'Best'), el('dd', {}, formatTime(timer.bestLap)),
        timer.mode === 'race' ? el('dt', {}, 'Total') : null,
        timer.mode === 'race' ? el('dd', {}, formatTime(timer.raceTime)) : null,
      ),
    ];
    if (timer.ghost) lapNodes.push(el('div.lap-ghost', {}, `Ghost: ${formatTime(timer.ghost.time)} (${timer.ghost.label})`));
    this.lapBox.replaceChildren(...lapNodes);

    // Centre messages.
    let msg: HTMLElement | null = null;
    if (timer.phase === 'countdown') {
      const n = Math.ceil(timer.countdown - 0.5);
      msg = el('div.count', {}, n > 0 ? String(n) : 'GO');
    } else if (timer.phase === 'finished') {
      msg = el('div.result', {},
        el('h2', {}, 'Finished'),
        el('p', {}, `Total ${formatTime(timer.raceTime)}`),
        el('p', {}, timer.laps.map((t, i) => `L${i + 1} ${formatTime(t)}`).join('  ·  ')),
        el('p.muted', {}, 'G for the garage, Esc for the menu'));
    } else if (timer.invalidMessage > 0) {
      msg = el('div.flash', {}, 'Lap not counted: missed a checkpoint');
    } else if (v.wallImpact > 4) {
      msg = el('div.flash', {}, 'Wall!');
    }
    if (msg) this.center.replaceChildren(msg);
    else if (this.center.childElementCount) this.center.replaceChildren();
  }
}
