import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  type Material,
} from 'three';
import type { Tune } from '../tuning/tune';

/** What the kit needs to know about a body (works for built bodies and downloaded models). */
export interface BodyInfo {
  z(u: number): number; // u = 0 front … 1 rear
  top(u: number): number;
  bottom(u: number): number;
  halfWidth(u: number): number;
  frontZ: number;
  rearZ: number;
}

const UNDERGLOW: Record<Exclude<Tune['underglow'], 'off'>, string> = {
  blue: '#2f7bff',
  green: '#25e36b',
  pink: '#ff3fb4',
  white: '#f2f4ff',
};

/**
 * Bolt-on parts, sized and placed from the body's own measured shape:
 * front lip / splitter / aero splitter with canards, side skirts, rear
 * diffuser, lip spoiler / ducktail / roof spoiler / GT wing, underglow.
 */
export function buildKit(info: BodyInfo, tune: Tune, paint: Material): Group {
  const g = new Group();
  const carbon = new MeshStandardMaterial({ color: '#17181b', roughness: 0.35, metalness: 0.35 });
  const add = (m: Mesh): void => {
    m.castShadow = true;
    g.add(m);
  };
  const box = (w: number, h: number, d: number, mat: Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): Mesh => {
    const m = new Mesh(new BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    add(m);
    return m;
  };

  // Front.
  const fw = info.halfWidth(0.04) * 2;
  const fy = info.bottom(0.03);
  if (tune.lip === 'lip') box(fw - 0.12, 0.04, 0.14, carbon, 0, fy + 0.02, info.frontZ + 0.08);
  if (tune.lip === 'splitter' || tune.lip === 'aero') box(fw, 0.022, 0.34, carbon, 0, fy + 0.005, info.frontZ + 0.1);
  if (tune.lip === 'aero') {
    // Two canards per side on the bumper corners.
    for (const sx of [-1, 1]) {
      for (const k of [0, 1]) {
        box(0.2, 0.012, 0.12, carbon, sx * (info.halfWidth(0.03) - 0.04), fy + 0.2 + k * 0.1, info.frontZ + 0.1, 0, sx * 0.4, sx * -0.18);
      }
    }
  }

  // Side skirts between the wheel arches.
  if (tune.skirts === 'skirts') {
    for (const sx of [-1, 1]) {
      const u0 = 0.25;
      const u1 = 0.76;
      const len = info.z(u1) - info.z(u0);
      const y = Math.max(info.bottom(0.5), info.bottom(0.3)) + 0.02;
      box(0.05, 0.09, len, carbon, sx * (info.halfWidth(0.5) + 0.005), y, (info.z(u0) + info.z(u1)) / 2);
    }
  }

  // Rear diffuser: an angled under-panel with vertical fins.
  if (tune.diffuser === 'diffuser') {
    const y = info.bottom(0.97) + 0.02;
    const z = info.rearZ - 0.16;
    const w = info.halfWidth(0.96) * 1.6;
    box(w, 0.02, 0.36, carbon, 0, y, z, -0.2);
    for (let i = -2; i <= 2; i++) box(0.012, 0.12, 0.34, carbon, (i * w) / 5.5, y + 0.03, z, -0.2);
  }

  // Rear spoiler or wing.
  const deckU = 0.965;
  const deckY = info.top(deckU);
  const deckZ = info.z(deckU);
  const rw = info.halfWidth(0.95) * 2;
  if (tune.wing === 'lip') box(rw - 0.35, 0.02, 0.1, paint, 0, deckY + 0.015, deckZ + 0.04, 0.25);
  if (tune.wing === 'ducktail') box(rw - 0.25, 0.025, 0.26, paint, 0, deckY + 0.03, deckZ, 0.32);
  if (tune.wing === 'roof') {
    // At the back edge of the roof: find where the roof line starts to drop.
    let uEnd = 0.6;
    const roof = info.top(0.5);
    for (let u = 0.5; u < 0.95; u += 0.01) {
      if (info.top(u) < roof - 0.06) {
        uEnd = u;
        break;
      }
    }
    box(info.halfWidth(uEnd) * 1.5, 0.025, 0.24, paint, 0, info.top(uEnd) + 0.02, info.z(uEnd), -0.12);
  }
  if (tune.wing === 'gt') {
    const z = info.z(0.93);
    const y = info.top(0.93);
    for (const sx of [-0.52, 0.52]) box(0.03, 0.3, 0.14, carbon, sx, y + 0.13, z);
    box(1.6, 0.03, 0.32, carbon, 0, y + 0.29, z + 0.04, -0.14);
    for (const sx of [-0.81, 0.81]) box(0.015, 0.16, 0.38, carbon, sx, y + 0.28, z + 0.04);
  }

  // Underglow: a soft coloured glow on the road under the car.
  if (tune.underglow !== 'off') {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 128;
    const ctx = c.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(32, 64, 4, 32, 64, 64);
      grad.addColorStop(0, 'rgba(255,255,255,0.9)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 64, 128);
    }
    const mat = new MeshBasicMaterial({
      map: new CanvasTexture(c),
      color: new Color(UNDERGLOW[tune.underglow]).multiplyScalar(2.5),
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
    });
    const glow = new Mesh(new PlaneGeometry(info.halfWidth(0.5) * 2.6, (info.rearZ - info.frontZ) * 1.05).rotateX(-Math.PI / 2), mat);
    glow.position.set(0, info.bottom(0.5) - 0.12, (info.frontZ + info.rearZ) / 2);
    glow.renderOrder = 2;
    g.add(glow);
    // Visible tube strips under the sills.
    for (const sx of [-1, 1]) {
      const tube = new Mesh(new BoxGeometry(0.02, 0.02, (info.rearZ - info.frontZ) * 0.5), new MeshBasicMaterial({ color: new Color(UNDERGLOW[tune.underglow]).multiplyScalar(3) }));
      tube.position.set(sx * (info.halfWidth(0.5) - 0.12), info.bottom(0.5) + 0.01, (info.frontZ + info.rearZ) / 2);
      g.add(tube);
    }
  }
  return g;
}
