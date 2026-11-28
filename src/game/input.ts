/**
 * Keyboard and (optional) gamepad. Produces a RawInput each frame plus
 * one-shot "actions" (shift up, camera, reset…).
 */
export interface RawInput {
  steer: number; // −1..1, positive = left
  throttle: number; // 0..1
  brake: number; // 0..1
  handbrake: number; // 0..1
  /** True when the values come from analog triggers/sticks (no ramping needed). */
  analog: boolean;
}

export type Action = 'shiftUp' | 'shiftDown' | 'gearboxMode' | 'camera' | 'reset' | 'telemetry' | 'steeringHelp' | 'tractionControl' | 'mute' | 'garage' | 'pause';

const KEY_ACTIONS: Record<string, Action> = {
  KeyE: 'shiftUp',
  KeyQ: 'shiftDown',
  KeyM: 'gearboxMode',
  KeyC: 'camera',
  KeyR: 'reset',
  KeyT: 'telemetry',
  KeyH: 'steeringHelp',
  KeyV: 'tractionControl',
  KeyN: 'mute',
  KeyG: 'garage',
  Escape: 'pause',
  KeyP: 'pause',
};

const PAD_ACTIONS: [number, Action][] = [
  [5, 'shiftUp'], // RB
  [4, 'shiftDown'], // LB
  [3, 'camera'], // Y
  [8, 'reset'], // Back / View
  [9, 'pause'], // Start / Menu
  [2, 'telemetry'], // X
];

export class Input {
  private keys = new Set<string>();
  private actions: Action[] = [];
  private padPrev: boolean[] = [];
  enabled = true;

  constructor(target: Window) {
    target.addEventListener('keydown', (e) => {
      if (!this.enabled || isTyping(e)) return;
      const tracked = DRIVE_KEYS.has(e.code) || e.code in KEY_ACTIONS;
      if (tracked) e.preventDefault();
      if (!e.repeat && KEY_ACTIONS[e.code]) this.actions.push(KEY_ACTIONS[e.code]);
      this.keys.add(e.code);
    });
    target.addEventListener('keyup', (e) => this.keys.delete(e.code));
    target.addEventListener('blur', () => this.keys.clear());
  }

  /** Actions since the last call. */
  takeActions(): Action[] {
    this.pollPadButtons();
    const a = this.actions;
    this.actions = [];
    return a;
  }

  read(): RawInput {
    const k = this.keys;
    const kb: RawInput = {
      steer: (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) - (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0),
      throttle: k.has('KeyW') || k.has('ArrowUp') ? 1 : 0,
      brake: k.has('KeyS') || k.has('ArrowDown') ? 1 : 0,
      handbrake: k.has('Space') ? 1 : 0,
      analog: false,
    };
    const pad = firstPad();
    if (!pad) return kb;
    const deadzone = (v: number): number => (Math.abs(v) < 0.08 ? 0 : (v - Math.sign(v) * 0.08) / 0.92);
    const steer = -deadzone(pad.axes[0] ?? 0);
    const throttle = pad.buttons[7]?.value ?? 0;
    const brake = pad.buttons[6]?.value ?? 0;
    const hb = pad.buttons[1]?.pressed || pad.buttons[0]?.pressed ? 1 : 0;
    const padActive = Math.abs(steer) > 0 || throttle > 0.02 || brake > 0.02 || hb > 0;
    if (!padActive) return kb;
    return {
      steer: Math.abs(kb.steer) > 0 ? kb.steer : Math.sign(steer) * steer * steer, // squared for finer centre control
      throttle: Math.max(kb.throttle, throttle),
      brake: Math.max(kb.brake, brake),
      handbrake: Math.max(kb.handbrake, hb),
      analog: true,
    };
  }

  private pollPadButtons(): void {
    const pad = firstPad();
    if (!pad) return;
    for (const [i, action] of PAD_ACTIONS) {
      const down = !!pad.buttons[i]?.pressed;
      if (down && !this.padPrev[i]) this.actions.push(action);
      this.padPrev[i] = down;
    }
  }
}

const DRIVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || t.isContentEditable;
}

function firstPad(): Gamepad | null {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
  for (const p of navigator.getGamepads()) if (p && p.connected) return p;
  return null;
}
