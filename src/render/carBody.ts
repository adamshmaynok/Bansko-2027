import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type Material,
} from 'three';
import type { CarId, CarSpec } from '../tuning/carSpec';
import { stockTyreRadius } from '../tuning/carSpec';

/**
 * Car bodies are swept ("lofted") surfaces. Each body type is described the
 * way a designer would sketch it: a side profile (bottom line, shoulder/hood/
 * deck line, roof line) and a plan-view width, all as keypoints along the
 * length u = 0 (front bumper) … 1 (rear bumper). The generator sweeps a
 * rounded cross-section along them and pushes the side in around each wheel
 * to open the wheel arches.
 *
 * The shapes follow each car's real proportions (length, height, overhangs,
 * windscreen and roof positions) but no specific manufacturer's design.
 */
type Key = [number, number];

export interface BodyDef {
  frontOverhang: number; // m from front bumper to front axle
  bottom: Key[]; // ground clearance line, m above the road
  shoulder: Key[]; // top of the lower body: bumper → bonnet → belt → boot/hatch
  halfWidth: Key[]; // plan view, m
  /** Greenhouse: windscreen base, roof front, roof rear, rear-glass base (u), roof height (m). */
  cabin: { u0: number; u1: number; u2: number; u3: number; roof: number; tumblehome: number; bPillar: number };
  lights: { headY: number; headH: number; tailY: number; tailH: number; tailBar?: boolean };
  grille: { y: number; h: number; w: number };
}

export const BODIES: Record<CarId, BodyDef> = {
  // Shown only while the real 3D model loads.
  octavia: {
    frontOverhang: 0.94,
    bottom: [[0, 0.3], [0.05, 0.2], [0.15, 0.15], [0.85, 0.15], [0.95, 0.24], [1, 0.36]],
    shoulder: [[0, 0.62], [0.02, 0.74], [0.08, 0.8], [0.2, 0.86], [0.33, 0.93], [0.6, 0.97], [0.85, 0.99], [0.95, 0.98], [0.99, 0.86], [1, 0.62]],
    halfWidth: [[0, 0.74], [0.04, 0.86], [0.12, 0.91], [0.5, 0.914], [0.85, 0.91], [0.96, 0.87], [1, 0.77]],
    cabin: { u0: 0.33, u1: 0.47, u2: 0.66, u3: 0.9, roof: 1.457, tumblehome: 0.8, bPillar: 0.565 },
    lights: { headY: 0.72, headH: 0.1, tailY: 0.86, tailH: 0.1 },
    grille: { y: 0.6, h: 0.14, w: 0.9 },
  },
  liftback: {
    frontOverhang: 0.94,
    bottom: [[0, 0.3], [0.05, 0.2], [0.15, 0.15], [0.85, 0.15], [0.95, 0.24], [1, 0.36]],
    shoulder: [[0, 0.62], [0.02, 0.74], [0.08, 0.8], [0.2, 0.86], [0.33, 0.93], [0.6, 0.97], [0.85, 0.99], [0.95, 0.98], [0.99, 0.86], [1, 0.62]],
    halfWidth: [[0, 0.74], [0.04, 0.85], [0.12, 0.9], [0.5, 0.907], [0.85, 0.9], [0.96, 0.86], [1, 0.76]],
    cabin: { u0: 0.33, u1: 0.47, u2: 0.66, u3: 0.9, roof: 1.46, tumblehome: 0.8, bPillar: 0.565 },
    lights: { headY: 0.72, headH: 0.1, tailY: 0.86, tailH: 0.1 },
    grille: { y: 0.6, h: 0.14, w: 0.9 },
  },
  hothatch: {
    frontOverhang: 0.87,
    bottom: [[0, 0.28], [0.05, 0.17], [0.15, 0.13], [0.86, 0.13], [0.95, 0.24], [1, 0.38]],
    shoulder: [[0, 0.6], [0.02, 0.73], [0.09, 0.79], [0.21, 0.85], [0.34, 0.93], [0.7, 0.97], [0.93, 0.99], [0.985, 0.94], [1, 0.62]],
    halfWidth: [[0, 0.74], [0.05, 0.86], [0.14, 0.895], [0.5, 0.9], [0.82, 0.9], [0.95, 0.87], [1, 0.8]],
    cabin: { u0: 0.34, u1: 0.48, u2: 0.84, u3: 0.975, roof: 1.44, tumblehome: 0.8, bPillar: 0.6 },
    lights: { headY: 0.72, headH: 0.1, tailY: 0.9, tailH: 0.12 },
    grille: { y: 0.6, h: 0.1, w: 0.95 },
  },
  v6coupe: {
    frontOverhang: 0.85,
    bottom: [[0, 0.26], [0.05, 0.15], [0.15, 0.12], [0.86, 0.12], [0.95, 0.22], [1, 0.34]],
    shoulder: [[0, 0.55], [0.03, 0.68], [0.12, 0.73], [0.3, 0.8], [0.42, 0.87], [0.7, 0.92], [0.85, 0.95], [0.96, 0.92], [1, 0.62]],
    halfWidth: [[0, 0.72], [0.05, 0.85], [0.16, 0.9], [0.45, 0.885], [0.75, 0.908], [0.9, 0.9], [0.97, 0.85], [1, 0.74]],
    cabin: { u0: 0.42, u1: 0.55, u2: 0.63, u3: 0.9, roof: 1.315, tumblehome: 0.72, bPillar: 0.62 },
    lights: { headY: 0.66, headH: 0.08, tailY: 0.84, tailH: 0.1, tailBar: false },
    grille: { y: 0.42, h: 0.16, w: 0.7 },
  },
  kr20: {
    frontOverhang: 0.95,
    bottom: [[0, 0.28], [0.05, 0.18], [0.15, 0.16], [0.85, 0.16], [0.95, 0.24], [1, 0.36]],
    shoulder: [[0, 0.5], [0.02, 0.64], [0.08, 0.71], [0.33, 0.85], [0.42, 0.9], [0.72, 0.92], [0.9, 0.92], [0.99, 0.84], [1, 0.62]],
    halfWidth: [[0, 0.72], [0.05, 0.83], [0.15, 0.86], [0.5, 0.865], [0.85, 0.865], [0.96, 0.83], [1, 0.75]],
    cabin: { u0: 0.4, u1: 0.53, u2: 0.66, u3: 0.84, roof: 1.29, tumblehome: 0.78, bPillar: 0.62 },
    lights: { headY: 0.63, headH: 0.07, tailY: 0.76, tailH: 0.08, tailBar: true },
    grille: { y: 0.42, h: 0.12, w: 0.9 },
  },
};

/** Smooth interpolation through keypoints (monotone cubic, so no overshoot bumps). */
function curve(keys: Key[]): (u: number) => number {
  const n = keys.length;
  const xs = keys.map((k) => k[0]);
  const ys = keys.map((k) => k[1]);
  const d: number[] = [];
  const m: number[] = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  return (u: number) => {
    if (u <= xs[0]) return ys[0];
    if (u >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (u > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = (u - xs[i]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

export interface BodyShape {
  group: Group;
  /** Body-frame z of a station u. */
  z(u: number): number;
  /** Height (body frame) of the top surface at u, roof included. */
  top(u: number): number;
  shoulder(u: number): number;
  bottom(u: number): number;
  halfWidth(u: number): number;
  frontZ: number;
  rearZ: number;
}

interface Mats {
  paint: Material;
  glass: Material;
  trim: Material;
  tail: Material;
  head: Material;
}

/**
 * Builds the body for a car, in the body frame (origin at the CG, −Z forward).
 * `paint` is a vertex-coloured material: wheel wells are painted dark via vertex colours.
 */
export function buildBody(car: CarSpec, mats: Mats): BodyShape {
  const def = BODIES[car.id];
  const L = car.length;
  const cg = car.cgHeight;
  const a = (1 - car.frontWeight) * car.wheelbase; // CG to front axle
  const frontZ = -a - def.frontOverhang;
  const zOf = (u: number): number => frontZ + u * L;
  const axleZ = [-a, -a + car.wheelbase];
  const R0 = stockTyreRadius(car);
  const archR = R0 + 0.045;
  const bottom = curve(def.bottom);
  const shoulder = curve(def.shoulder);
  const width = curve(def.halfWidth);
  const wellX = Math.min(car.baseTrackFront, car.baseTrackRear) / 2 - car.stock.tyreWidthF / 2000 - 0.04;
  const group = new Group();

  // ---- Lower body ---------------------------------------------------------------
  const stations = 220;
  const ringHalf = (w: number, yb: number, yt: number): [number, number][] => {
    const rb = 0.07;
    const rt = Math.min(0.2, Math.max(0.06, (yt - yb) * 0.45));
    const pts: [number, number][] = [[0, yb], [(w - rb) * 0.5, yb]];
    for (let k = 0; k <= 3; k++) {
      const ang = -Math.PI / 2 + (k / 3) * (Math.PI / 2);
      pts.push([w - rb + rb * Math.cos(ang), yb + rb + rb * Math.sin(ang)]);
    }
    // The side, finely sampled so the wheel arches cut a clean circle.
    const side0 = yb + rb;
    const side1 = yt - rt;
    for (let k = 1; k < 16; k++) {
      const t = k / 16;
      pts.push([w + 0.014 * Math.sin(t * Math.PI), side0 + (side1 - side0) * t]); // slight bulge at mid-door height
    }
    for (let k = 0; k <= 5; k++) {
      const ang = (k / 5) * (Math.PI / 2);
      pts.push([w - rt + rt * Math.cos(ang), yt - rt + rt * Math.sin(ang)]);
    }
    pts.push([(w - rt) * 0.5, yt + 0.006], [0, yt + 0.01]);
    return pts;
  };
  const half0 = ringHalf(1, 0, 1).length;
  const ringN = half0 * 2 - 2; // full ring without duplicating the centre points
  const pos: number[] = [];
  const col: number[] = [];
  const paintC = new Color(1, 1, 1);
  const wellC = new Color(0.03, 0.03, 0.035);
  for (let s = 0; s <= stations; s++) {
    const u = s / stations;
    const z = zOf(u);
    const yb = bottom(u) - cg;
    const yt = shoulder(u) - cg;
    const w = width(u);
    const half = ringHalf(w, yb, yt);
    // Full ring: right side bottom→top, then left side top→bottom (mirrored).
    const ring: [number, number][] = [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y] as [number, number])];
    for (const [x0, y] of ring) {
      let x = x0;
      let dark = false;
      for (const az of axleZ) {
        const dz = z - az;
        const dy = y - (R0 - cg);
        const d2 = dz * dz + dy * dy;
        if (Math.abs(x) > wellX - 0.01) {
          // Inside the arch: push the side in to open the wheel well.
          if (d2 < archR * archR) {
            x = Math.sign(x) * wellX;
            dark = true;
          } else if (d2 < (archR + 0.03) * (archR + 0.03)) dark = true; // thin dark arch lip
        }
      }
      pos.push(x, y, z);
      const c = dark ? wellC : paintC;
      col.push(c.r, c.g, c.b);
    }
  }
  const idx: number[] = [];
  for (let s = 0; s < stations; s++) {
    for (let k = 0; k < ringN; k++) {
      const a0 = s * ringN + k;
      const a1 = s * ringN + ((k + 1) % ringN);
      const b0 = a0 + ringN;
      const b1 = a1 + ringN;
      idx.push(a0, a1, b0, a1, b1, b0); // outward-facing winding
    }
  }
  // End caps (fan from the ring centre).
  for (const s of [0, stations]) {
    const base = s * ringN;
    let cx = 0;
    let cy = 0;
    for (let k = 0; k < ringN; k++) cy += pos[(base + k) * 3 + 1];
    cy /= ringN;
    const centre = pos.length / 3;
    pos.push(cx, cy, pos[base * 3 + 2]);
    col.push(1, 1, 1);
    for (let k = 0; k < ringN; k++) {
      const k1 = (k + 1) % ringN;
      if (s === 0) idx.push(centre, base + k, base + k1);
      else idx.push(centre, base + k1, base + k);
    }
    cx = 0;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const lower = new Mesh(g, mats.paint);
  lower.castShadow = true;
  group.add(lower);

  // ---- Greenhouse: glass with painted roof and pillars ---------------------------
  const c = def.cabin;
  const roofAt = (u: number): number => {
    const belt = shoulder(u);
    if (u <= c.u1) {
      const t = Math.min(1, Math.max(0, (u - c.u0) / (c.u1 - c.u0)));
      return belt + (c.roof - belt) * Math.sin((t * Math.PI) / 2) ** 0.8;
    }
    if (u <= c.u2) {
      const t = (u - c.u1) / (c.u2 - c.u1);
      return c.roof + 0.012 * Math.sin(t * Math.PI);
    }
    const t = Math.min(1, Math.max(0, (u - c.u2) / (c.u3 - c.u2)));
    return belt + (c.roof - belt) * Math.cos((t * Math.PI) / 2) ** 1.1;
  };
  const gStations = 60;
  const gRing = 9; // per side, belt → roof centre
  const gPos: number[] = [];
  const glassIdx: number[] = [];
  const paintIdx: number[] = [];
  for (let s = 0; s <= gStations; s++) {
    const u = c.u0 + ((c.u3 - c.u0) * s) / gStations;
    const z = zOf(u);
    const belt = shoulder(u) - cg + 0.005;
    const top = roofAt(u) - cg;
    const wB = width(u) * 0.94;
    const wT = wB * c.tumblehome;
    const pts: [number, number][] = [];
    for (let k = 0; k <= gRing; k++) {
      const t = k / gRing;
      if (t < 0.7) {
        const q = t / 0.7;
        pts.push([wB + (wT - wB) * q, belt + (top - 0.06 - belt) * q]);
      } else {
        const q = (t - 0.7) / 0.3;
        const ang = q * (Math.PI / 2);
        pts.push([wT * Math.cos(ang), top - 0.06 + 0.06 * Math.sin(ang)]);
      }
    }
    const ring = [...pts, ...pts.slice(0, -1).reverse().map(([x, y]) => [-x, y] as [number, number])];
    for (const [x, y] of ring) gPos.push(x, y, z);
  }
  const gN = gRing * 2 + 1;
  for (let s = 0; s < gStations; s++) {
    const u = c.u0 + ((c.u3 - c.u0) * (s + 0.5)) / gStations;
    for (let k = 0; k < gN - 1; k++) {
      const a0 = s * gN + k;
      const b0 = a0 + gN;
      const tRing = Math.min(k, gN - 2 - k) / gRing; // 0 at belt, 1 at the roof centre
      const roofPanel = u > c.u1 + 0.015 && u < c.u2 - 0.01 && tRing > 0.68;
      const aPillar = u < c.u1 + 0.01 && tRing < 0.72 && tRing > 0.5;
      const bPillar = Math.abs(u - c.bPillar) < 0.012 && tRing < 0.72;
      const cPillar = u > c.u2 + (c.u3 - c.u2) * 0.25 && tRing < 0.72 && tRing > 0.18 && c.u3 - c.u2 > 0.2;
      const list = roofPanel || aPillar || bPillar || cPillar ? paintIdx : glassIdx;
      list.push(a0, a0 + 1, b0, a0 + 1, b0 + 1, b0);
    }
  }
  const gg = new BufferGeometry();
  gg.setAttribute('position', new Float32BufferAttribute(gPos, 3));
  gg.setAttribute('color', new Float32BufferAttribute(new Array(gPos.length).fill(1), 3));
  gg.setIndex([...glassIdx, ...paintIdx]);
  gg.addGroup(0, glassIdx.length, 0);
  gg.addGroup(glassIdx.length, paintIdx.length, 1);
  gg.computeVertexNormals();
  const cabin = new Mesh(gg, [mats.glass, mats.paint]);
  cabin.castShadow = true;
  group.add(cabin);

  // ---- Details: lights, grille, mirrors, plates, exhaust ---------------------------
  const lightLens = mats.head;
  const tailLens = mats.tail;
  const L1 = def.lights;
  const wFront = width(0.02);
  const wRear = width(0.985);
  for (const sx of [-1, 1]) {
    const head = new Mesh(new BoxGeometry(0.42, L1.headH, 0.2), lightLens);
    head.position.set(sx * (wFront - 0.25), L1.headY - cg, zOf(0.018));
    head.rotation.y = sx * 0.25;
    group.add(head);
    const tail = new Mesh(new BoxGeometry(L1.tailBar ? 0.5 : 0.36, L1.tailH, 0.12), tailLens);
    tail.position.set(sx * (wRear - (L1.tailBar ? 0.3 : 0.22)), L1.tailY - cg, zOf(0.99));
    tail.rotation.y = -sx * 0.2;
    group.add(tail);
    // Mirror on a short arm at the base of the A-pillar.
    const mirror = new Mesh(new BoxGeometry(0.2, 0.12, 0.1), mats.paint);
    mirror.position.set(sx * (width(c.u0) + 0.1), shoulder(c.u0) - cg + 0.1, zOf(c.u0 + 0.025));
    group.add(mirror);
    // Exhaust tip.
    const pipe = new Mesh(new CylinderGeometry(0.045, 0.045, 0.12, 12).rotateX(Math.PI / 2), new MeshStandardMaterial({ color: '#8a8d92', metalness: 0.9, roughness: 0.3 }));
    pipe.position.set(sx * 0.45, bottom(0.99) - cg + 0.06, zOf(1) + 0.02);
    if (sx > 0 || car.id === 'v6coupe') group.add(pipe);
  }
  if (L1.tailBar) {
    const bar = new Mesh(new BoxGeometry(wRear * 2 - 0.4, L1.tailH * 0.5, 0.05), tailLens);
    bar.position.set(0, L1.tailY - cg, zOf(0.995));
    group.add(bar);
  }
  const grille = new Mesh(new BoxGeometry(def.grille.w, def.grille.h, 0.06), mats.trim);
  grille.position.set(0, def.grille.y - cg, zOf(0.004));
  group.add(grille);
  const plate = plateMaterial();
  const plateF = new Mesh(new PlaneGeometry(0.52, 0.11), plate);
  plateF.position.set(0, def.grille.y - cg - def.grille.h / 2 - 0.08, zOf(0) - 0.012);
  plateF.rotation.y = Math.PI;
  group.add(plateF);
  const plateR = new Mesh(new PlaneGeometry(0.52, 0.11), plate);
  plateR.position.set(0, L1.tailY - cg - 0.2, zOf(1) + 0.012);
  group.add(plateR);
  // Dark floor so the underside reads as a car, not a hollow shell.
  const floor = new Mesh(new BoxGeometry(wellX * 2 - 0.1, 0.06, (a + car.wheelbase - a) * 0.9), mats.trim);
  floor.position.set(0, bottom(0.5) - cg + 0.04, zOf(0.5));
  group.add(floor);

  const topFn = (u: number): number => (u > c.u0 && u < c.u3 ? Math.max(roofAt(u), shoulder(u)) : shoulder(u)) - cg;
  return {
    group,
    z: zOf,
    top: topFn,
    shoulder: (u) => shoulder(u) - cg,
    bottom: (u) => bottom(u) - cg,
    halfWidth: width,
    frontZ,
    rearZ: zOf(1),
  };
}

/** A yellow number plate with a generic number. */
let plateMat: MeshBasicMaterial | null = null;
export function plateMaterial(): MeshBasicMaterial {
  if (plateMat) return plateMat;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 56;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f4c51c';
    ctx.fillRect(0, 0, 256, 56);
    ctx.fillStyle = '#1b3f8f';
    ctx.fillRect(0, 0, 30, 56);
    ctx.fillStyle = '#111';
    ctx.font = '700 36px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('12·345·67', 143, 30);
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, 253, 53);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  plateMat = new MeshBasicMaterial({ map: t });
  plateMat.color.setScalar(0.85);
  return plateMat;
}
