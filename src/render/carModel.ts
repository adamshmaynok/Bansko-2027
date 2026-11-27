import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  Shape,
  SpotLight,
  Vector2,
  Vector3,
} from 'three';
import type { Vehicle } from '../physics/vehicle';
import { CAR } from '../tuning/carSpec';
import { deriveSetup, type AxleGeometry, type DerivedSetup } from '../tuning/derive';
import type { Tune, WheelStyle } from '../tuning/tune';
import { roundelTexture, shadowTexture } from './textures';

/**
 * Low-poly body for the invented KR-20 coupe: a long hood, short deck,
 * fastback roof. Built from a side profile extruded across the width.
 * Profile coordinates are (z, height above the road at stock ride height);
 * front of the car is −z.
 */
const H0 = CAR.cgHeight; // shift profile heights into the CG-relative body frame
const AXLE_F = -(1 - CAR.frontWeight) * CAR.wheelbase;
const AXLE_R = CAR.frontWeight * CAR.wheelbase;
const ARCH_R = CAR.archTopAboveGround - CAR.stockTyreRadius;
const SILL = 0.17;

function archPoints(cz: number): [number, number][] {
  const cy = CAR.stockTyreRadius;
  const phi0 = Math.asin((SILL - cy) / ARCH_R); // negative
  const pts: [number, number][] = [];
  const from = Math.PI - phi0;
  const to = phi0;
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const phi = from + ((to - from) * i) / n;
    pts.push([cz + ARCH_R * Math.cos(phi), cy + ARCH_R * Math.sin(phi)]);
  }
  return pts;
}

const LOWER_BODY: [number, number][] = [
  [-2.1, 0.22], [-1.62, SILL],
  ...archPoints(AXLE_F),
  ...archPoints(AXLE_R),
  [1.72, 0.18], [2.12, 0.26], [2.19, 0.4], [2.2, 0.62], [2.15, 0.84], [1.55, 0.92], [0.95, 0.94],
  [-0.8, 0.92], [-1.3, 0.85], [-1.95, 0.76], [-2.14, 0.68], [-2.2, 0.52], [-2.18, 0.34],
];

const CABIN: [number, number][] = [
  [-0.82, 0.9], [-0.13, 1.25], [0.55, 1.26], [1.5, 0.93], [1.42, 0.88], [-0.7, 0.88],
];

const ROOF: [number, number][] = [
  [-0.2, 1.235], [-0.12, 1.268], [0.56, 1.278], [0.66, 1.245],
];

const BEVEL = 0.03;
const BODY_DEPTH = CAR.bodyHalfWidth * 2 - BEVEL * 2;

function extrude(points: [number, number][], width: number, bevel: number): ExtrudeGeometry {
  const s = new Shape(points.map(([z, y]) => new Vector2(z, y - H0)));
  const g = new ExtrudeGeometry(s, { depth: width, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 4 });
  // Shape x → car z, extrusion → car x (centred).
  g.rotateY(-Math.PI / 2);
  g.translate(width / 2, 0, 0);
  g.computeVertexNormals();
  return g;
}

/** A thin ribbon draped along a top polyline (for stripes). */
function ribbon(points: [number, number][], x0: number, x1: number, lift: number): BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  points.forEach(([z, y], i) => {
    const yy = y - H0 + lift;
    pos.push(x0, yy, z, x1, yy, z);
    if (i > 0) {
      const a = (i - 1) * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function paintMaterial(tune: Tune): MeshPhysicalMaterial {
  const m = new MeshPhysicalMaterial({ color: new Color(tune.paint) });
  if (tune.finish === 'matte') {
    m.roughness = 0.75;
    m.metalness = 0.05;
  } else if (tune.finish === 'metallic') {
    m.roughness = 0.38;
    m.metalness = 0.55;
    m.clearcoat = 1;
    m.clearcoatRoughness = 0.08;
  } else {
    m.roughness = 0.3;
    m.metalness = 0.05;
    m.clearcoat = 1;
    m.clearcoatRoughness = 0.05;
  }
  return m;
}

/** Box stretched between two points (for spokes and struts). */
function beam(a: Vector3, b: Vector3, w: number, t: number, mat: Material): Mesh {
  const len = a.distanceTo(b);
  const m = new Mesh(new BoxGeometry(t, len, w), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return m;
}

interface WheelVisual {
  root: Group; // positioned at the wheel centre, steered
  camber: Group; // tilted by camber
  spinner: Group; // rolls
}

/**
 * Builds one wheel with its outer face towards +X. Left wheels are mirrored.
 * The rim face sits at the hub, so a low offset (or a wide rim) shows a deep lip.
 */
function buildWheel(geo: AxleGeometry, style: WheelStyle, color: string, side: -1 | 1): WheelVisual {
  const root = new Group();
  const camber = new Group();
  const spinner = new Group();
  const mirror = new Group();
  mirror.scale.x = side;
  root.add(camber);
  camber.add(spinner);
  spinner.add(mirror);

  const R = geo.tyreRadius;
  const rr = geo.rimRadius;
  const rw = geo.rimWidth;
  const tw = geo.tyreWidth;

  // Tyre: a lathe from bead to tread, so a stretched tyre visibly leans in.
  const prof: Vector2[] = [
    new Vector2(rr * 0.99, -rw / 2),
    new Vector2(rr + (R - rr) * 0.55, -tw / 2 - 0.004),
    new Vector2(R - 0.018, -tw / 2 + 0.004),
    new Vector2(R, -tw / 2 + 0.022),
    new Vector2(R, tw / 2 - 0.022),
    new Vector2(R - 0.018, tw / 2 - 0.004),
    new Vector2(rr + (R - rr) * 0.55, tw / 2 + 0.004),
    new Vector2(rr * 0.99, rw / 2),
  ];
  const tyreGeo = new LatheGeometry(prof, 30).rotateZ(-Math.PI / 2);
  const rubber = new MeshStandardMaterial({ color: '#141416', roughness: 0.92, side: DoubleSide });
  mirror.add(new Mesh(tyreGeo, rubber));

  const metal = new MeshStandardMaterial({ color: new Color(color), metalness: 0.75, roughness: 0.28 });
  const polished = new MeshStandardMaterial({ color: '#d8dade', metalness: 0.9, roughness: 0.18 });
  const dark = new MeshStandardMaterial({ color: '#1b1c1f', metalness: 0.4, roughness: 0.6, side: DoubleSide });

  // Rim barrel (inside) and outer lip ring.
  const barrel = new Mesh(new CylinderGeometry(rr * 0.97, rr * 0.97, rw, 28, 1, true).rotateZ(Math.PI / 2), dark);
  mirror.add(barrel);
  const lipMat = style === 'dish' ? polished : metal;
  const lip = new Mesh(new RingGeometry(rr * 0.86, rr * 1.01, 32).rotateY(Math.PI / 2), lipMat);
  lip.position.x = rw / 2 - 0.002;
  mirror.add(lip);

  // Face position: at the hub, which sits `offset` outboard of the wheel centreline.
  const face = Math.min(geo.offset + 0.012, rw / 2 - 0.01);
  const outer = rw / 2 - 0.006;
  if (style === 'dish') {
    // Flat face at the hub; the polished barrel between it and the lip is the "dish".
    const dish = new Mesh(new CylinderGeometry(rr * 0.87, rr * 0.87, outer - face, 28, 1, true).rotateZ(Math.PI / 2), polished);
    dish.position.x = (outer + face) / 2;
    mirror.add(dish);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const dir = new Vector3(0, Math.cos(a), Math.sin(a));
      mirror.add(beam(dir.clone().multiplyScalar(0.06).setX(face), dir.clone().multiplyScalar(rr * 0.86).setX(face), 0.05, 0.022, metal));
    }
  } else if (style === 'turbofan') {
    const disc = new Mesh(new CylinderGeometry(rr * 0.86, rr * 0.86, 0.02, 28).rotateZ(Math.PI / 2), metal);
    disc.position.x = outer - 0.02;
    mirror.add(disc);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const dir = new Vector3(0, Math.cos(a), Math.sin(a));
      const fin = beam(dir.clone().multiplyScalar(0.09).setX(outer - 0.005), dir.clone().multiplyScalar(rr * 0.82).setX(outer - 0.005), 0.012, 0.02, dark);
      fin.rotateOnAxis(new Vector3(0, 1, 0), 0.5);
      mirror.add(fin);
    }
  } else {
    // Spokes run from the hub out to the lip: concave when the face sits deep.
    const n = style === 'fivespoke' ? 5 : 10;
    const w = style === 'fivespoke' ? 0.075 : 0.022;
    for (let set = 0; set < (style === 'mesh' ? 2 : 1); set++) {
      for (let i = 0; i < n; i++) {
        const twist = style === 'mesh' ? (set ? 0.22 : -0.22) : 0;
        const a = (i / n) * Math.PI * 2;
        const a2 = a + twist;
        const hub = new Vector3(face, Math.cos(a) * 0.07, Math.sin(a) * 0.07);
        const rim = new Vector3(outer - 0.004, Math.cos(a2) * rr * 0.87, Math.sin(a2) * rr * 0.87);
        mirror.add(beam(hub, rim, w, 0.02, metal));
      }
    }
  }
  const cap = new Mesh(new CylinderGeometry(0.075, 0.075, 0.03, 16).rotateZ(Math.PI / 2), metal);
  cap.position.x = face;
  mirror.add(cap);

  // Brake disc spins; the caliper stays put.
  const disc = new Mesh(new CylinderGeometry(rr * 0.78, rr * 0.78, 0.028, 24).rotateZ(Math.PI / 2), new MeshStandardMaterial({ color: '#5c5e63', metalness: 0.8, roughness: 0.45 }));
  disc.position.x = face - 0.06;
  mirror.add(disc);
  const caliperMirror = new Group();
  caliperMirror.scale.x = side;
  const caliper = new Mesh(new BoxGeometry(0.06, 0.12, 0.2), new MeshStandardMaterial({ color: '#c3352b', roughness: 0.5 }));
  caliper.position.set(face - 0.06, rr * 0.62, rr * 0.25);
  caliperMirror.add(caliper);
  camber.add(caliperMirror);

  return { root, camber, spinner };
}

export class CarModel {
  readonly root = new Group();
  private body = new Group();
  private wheels: WheelVisual[] = [];
  private tailMat = new MeshBasicMaterial({ color: new Color(1.2, 0.05, 0.05) });
  private headMat = new MeshBasicMaterial({ color: new Color(2.2, 2.2, 2.0) });
  private shadow: Mesh;
  private lights: SpotLight[] = [];
  private readonly ghost: boolean;
  setup!: DerivedSetup;

  constructor(tune: Tune, opts: { ghost?: boolean } = {}) {
    this.root.add(this.body);
    this.shadow = new Mesh(new PlaneGeometry(2.3, 4.9).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }));
    this.shadow.renderOrder = 1;
    this.ghost = !!opts.ghost;
    this.rebuild(tune);
  }

  /** The shadow lives in world space (it stays on the road), so add it to the scene separately. */
  get shadowMesh(): Mesh {
    return this.shadow;
  }

  rebuild(tune: Tune): void {
    this.setup = deriveSetup(tune);
    disposeTree(this.body);
    this.body.clear();
    this.wheels = [];
    const paint = paintMaterial(tune);
    const glass = new MeshPhysicalMaterial({ color: '#0b0f16', metalness: 0.1, roughness: 0.05, clearcoat: 1 });
    const trim = new MeshStandardMaterial({ color: '#111216', roughness: 0.6 });
    const carbon = new MeshStandardMaterial({ color: '#16171a', roughness: 0.35, metalness: 0.3 });
    const decal = new MeshStandardMaterial({ color: new Color(tune.liveryColor), roughness: 0.35, side: DoubleSide });

    this.body.add(new Mesh(extrude(LOWER_BODY, BODY_DEPTH, BEVEL), paint));
    this.body.add(new Mesh(extrude(CABIN, 1.4, 0.02), glass));
    this.body.add(new Mesh(extrude(ROOF, 1.32, 0.02), paint));

    // Hide the see-through gap behind the arches.
    for (const z of [AXLE_F, AXLE_R]) {
      const liner = new Mesh(new BoxGeometry(1.1, 0.5, 0.7), trim);
      liner.position.set(0, 0.42 - H0, z);
      this.body.add(liner);
    }
    const floor = new Mesh(new BoxGeometry(1.5, 0.1, 3.9), trim);
    floor.position.set(0, SILL + 0.06 - H0, 0.05);
    this.body.add(floor);

    // Lights, grille, mirrors.
    for (const sx of [-1, 1]) {
      const head = new Mesh(new BoxGeometry(0.38, 0.07, 0.12), this.headMat);
      head.position.set(sx * 0.56, 0.665 - H0, -2.135);
      head.rotation.x = 0.35;
      this.body.add(head);
      const mirror = new Mesh(new BoxGeometry(0.16, 0.09, 0.12), paint);
      mirror.position.set(sx * 0.82, 0.98 - H0, -0.62);
      this.body.add(mirror);
    }
    const tail = new Mesh(new BoxGeometry(1.5, 0.07, 0.04), this.tailMat);
    tail.position.set(0, 0.74 - H0, 2.19);
    this.body.add(tail);
    const grille = new Mesh(new BoxGeometry(0.9, 0.12, 0.05), trim);
    grille.position.set(0, 0.42 - H0, -2.2);
    this.body.add(grille);

    // Aero parts.
    if (tune.lip !== 'none') {
      const splitter = tune.lip === 'splitter';
      const lipMesh = new Mesh(new BoxGeometry(splitter ? 1.84 : 1.68, splitter ? 0.025 : 0.05, splitter ? 0.36 : 0.16), carbon);
      lipMesh.position.set(0, (splitter ? 0.19 : 0.21) - H0, splitter ? -2.16 : -2.13);
      this.body.add(lipMesh);
    }
    if (tune.wing === 'ducktail') {
      const duck = new Mesh(new BoxGeometry(1.45, 0.025, 0.26), paint);
      duck.position.set(0, 0.885 - H0, 2.1);
      duck.rotation.x = 0.32;
      this.body.add(duck);
    } else if (tune.wing === 'gt') {
      for (const sx of [-0.52, 0.52]) {
        const post = new Mesh(new BoxGeometry(0.03, 0.3, 0.14), carbon);
        post.position.set(sx, 1.05 - H0, 1.96);
        this.body.add(post);
      }
      const blade = new Mesh(new BoxGeometry(1.6, 0.03, 0.32), carbon);
      blade.position.set(0, 1.21 - H0, 2.0);
      blade.rotation.x = -0.14;
      this.body.add(blade);
      for (const sx of [-0.81, 0.81]) {
        const plate = new Mesh(new BoxGeometry(0.015, 0.16, 0.38), carbon);
        plate.position.set(sx, 1.2 - H0, 2.0);
        this.body.add(plate);
      }
    }

    // Livery.
    const topLine: [number, number][] = [[-2.13, 0.69], [-1.95, 0.77], [-1.3, 0.86], [-0.82, 0.93]];
    const roofLine: [number, number][] = [[-0.18, 1.27], [-0.12, 1.3], [0.56, 1.31], [0.64, 1.28]];
    const deckLine: [number, number][] = [[0.98, 0.95], [1.55, 0.93], [2.14, 0.86]];
    if (tune.livery === 'stripes') {
      for (const line of [topLine, roofLine, deckLine]) {
        for (const x of [-0.27, 0.07]) this.body.add(new Mesh(ribbon(line, x, x + 0.2, BEVEL + 0.006), decal));
      }
    } else if (tune.livery === 'sideline') {
      for (const sx of [-1, 1]) {
        const band = new Mesh(new PlaneGeometry(3.1, 0.07), decal);
        band.rotation.y = (sx * Math.PI) / 2;
        band.position.set(sx * (CAR.bodyHalfWidth + 0.004), 0.56 - H0, 0.1);
        band.rotation.z = sx * 0.04;
        this.body.add(band);
      }
    } else if (tune.livery === 'roundel') {
      const tex = roundelTexture(tune.liveryColor, '27');
      const m = new MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.4 });
      for (const sx of [-1, 1]) {
        const r = new Mesh(new PlaneGeometry(0.5, 0.5), m);
        r.rotation.y = (sx * Math.PI) / 2;
        r.position.set(sx * (CAR.bodyHalfWidth + 0.004), 0.58 - H0, 0.05);
        this.body.add(r);
      }
    }

    // Wheels.
    const geoms = [this.setup.front, this.setup.front, this.setup.rear, this.setup.rear];
    const sides: (-1 | 1)[] = [-1, 1, -1, 1];
    for (let i = 0; i < 4; i++) {
      const w = buildWheel(geoms[i], tune.wheelStyle, tune.wheelColor, sides[i]);
      this.wheels.push(w);
      this.body.add(w.root);
    }
    // Headlight beams stay attached across rebuilds.
    for (const l of this.lights) this.body.add(l, l.target);
    if (this.ghost) this.makeGhost();
  }

  /** Two real spot lights for driving at night (skipped in the garage). */
  enableHeadlights(): void {
    if (this.lights.length) return;
    for (const sx of [-0.56, 0.56]) {
      const l = new SpotLight('#fff1dc', 60, 70, 0.42, 0.55, 1.6);
      l.position.set(sx, 0.66 - H0, -2.2);
      l.target.position.set(sx * 1.6, -0.8, -20);
      this.lights.push(l);
      this.body.add(l, l.target);
    }
  }

  setBrakeLights(on: boolean): void {
    this.tailMat.color.setRGB(on ? 4 : 1.2, 0.05, 0.05);
  }

  setPose(position: Vector3, orientation: Quaternion): void {
    this.root.position.copy(position);
    this.root.quaternion.copy(orientation);
  }

  /** Place the blob shadow on the ground under the car. */
  placeShadow(groundY: number): void {
    const p = this.root.position;
    this.shadow.position.set(p.x, groundY + 0.015, p.z);
    const e = new Vector3(0, 0, -1).applyQuaternion(this.root.quaternion);
    this.shadow.rotation.y = Math.atan2(-e.x, -e.z);
  }

  /** Wheels follow the physics: strut length, steer + toe, camber, spin. */
  updateWheels(v: Vehicle): void {
    const c = new Vector3();
    for (let i = 0; i < 4; i++) {
      const w = v.wheels[i];
      const vis = this.wheels[i];
      w.centreLocal(c);
      vis.root.position.copy(c);
      vis.root.rotation.y = w.steerAngle;
      vis.camber.rotation.z = -w.side * w.camberBody;
      vis.spinner.rotation.x = -w.spinAngle;
    }
  }

  private makeGhost(): void {
    this.root.traverse((o: Object3D) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      m.material = new MeshBasicMaterial({ color: '#7fd6ff', transparent: true, opacity: 0.18, depthWrite: false });
    });
    this.shadow.visible = false;
  }
}

function disposeTree(o: Object3D): void {
  o.traverse((c) => {
    const m = c as Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      const tex = (mat as MeshStandardMaterial).map;
      tex?.dispose();
      mat.dispose();
    }
  });
}
