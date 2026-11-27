import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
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
  SpotLight,
  Vector2,
  Vector3,
} from 'three';
import type { Vehicle } from '../physics/vehicle';
import { deriveSetup, type AxleGeometry, type DerivedSetup } from '../tuning/derive';
import type { Tune, WheelStyle } from '../tuning/tune';
import { buildBody, plateMaterial, type BodyShape } from './carBody';
import { fitModel, loadModel, MODELS } from './carModels';
import { roundelTexture, shadowTexture } from './textures';

/** A thin ribbon draped over the body along a list of (z, y) points (for stripes). */
function ribbon(points: [number, number][], x0: number, x1: number): BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  points.forEach(([z, y], i) => {
    pos.push(x0, y, z, x1, y, z);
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
  // Vertex colours darken the wheel wells; everything else is the paint colour.
  const m = new MeshPhysicalMaterial({ color: new Color(tune.paint), vertexColors: true });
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
  // Lamp lenses: glassy by day, glowing when lit (emissive).
  private tailMat = new MeshStandardMaterial({ color: '#7d0a10', roughness: 0.15, metalness: 0.1, emissive: new Color('#ff2020'), emissiveIntensity: 0.12 });
  private headMat = new MeshStandardMaterial({ color: '#dfe6ee', roughness: 0.06, metalness: 0.3, emissive: new Color('#fff4e0'), emissiveIntensity: 0 });
  private shape: BodyShape | null = null;
  private buildToken = 0;
  private shadow: Mesh;
  private lights: SpotLight[] = [];
  private readonly ghost: boolean;
  setup!: DerivedSetup;

  constructor(tune: Tune, opts: { ghost?: boolean } = {}) {
    this.root.add(this.body);
    this.shadow = new Mesh(new PlaneGeometry(2.3, 4.9).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: shadowTexture(), transparent: true, opacity: 0.55, depthWrite: false }));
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
    const glass = new MeshPhysicalMaterial({ color: '#141b24', metalness: 0.2, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.4 });
    const trim = new MeshStandardMaterial({ color: '#111216', roughness: 0.6 });
    const carbon = new MeshStandardMaterial({ color: '#16171a', roughness: 0.35, metalness: 0.3 });
    const decal = new MeshStandardMaterial({ color: new Color(tune.liveryColor), roughness: 0.35, side: DoubleSide });

    const car = this.setup.car;
    const shape = buildBody(car, { paint, glass, trim, tail: this.tailMat, head: this.headMat });
    this.body.add(shape.group);
    this.shape = shape;

    // A real 3D model, if this car has one: it replaces the hand-built body
    // as soon as it has loaded (the wheels stay ours, driven by the physics).
    const def = MODELS[car.id];
    const token = ++this.buildToken;
    if (def) {
      loadModel(def)
        .then((gltf) => {
          if (token !== this.buildToken) return; // the car was changed meanwhile
          const fitted = fitModel(gltf, def, car, { paint, glass, tail: this.tailMat, head: this.headMat });
          this.body.remove(shape.group);
          this.body.add(fitted.object);
          if (this.ghost) this.makeGhost();
          if (def.hasPlates) return;
          // Yellow number plates on the model's own bumpers.
          const plate = plateMaterial();
          const yF = fitted.bottom(0.03) + 0.28;
          const yR = fitted.bottom(0.97) + 0.42;
          const pf = new Mesh(new PlaneGeometry(0.52, 0.11), plate);
          pf.position.set(0, yF, fitted.surfaceZ(yF, true) - 0.008);
          pf.rotation.y = Math.PI;
          const pr = new Mesh(new PlaneGeometry(0.52, 0.11), plate);
          pr.position.set(0, yR, fitted.surfaceZ(yR, false) + 0.008);
          fitted.object.add(pf, pr);
          if (this.ghost) this.makeGhost();
        })
        .catch((err) => console.warn('car model failed to load; keeping the built body', err));
    }
    const W = car.width / 2;

    // Aero parts, placed from the body's own shape.
    if (tune.lip !== 'none') {
      const splitter = tune.lip === 'splitter';
      const lipMesh = new Mesh(new BoxGeometry(W * 2 - (splitter ? 0 : 0.12), splitter ? 0.025 : 0.05, splitter ? 0.36 : 0.16), carbon);
      lipMesh.position.set(0, shape.bottom(0.02) + (splitter ? 0.0 : 0.02), shape.frontZ + (splitter ? 0.06 : 0.08));
      lipMesh.castShadow = true;
      this.body.add(lipMesh);
    }
    const deckU = 0.97;
    if (tune.wing === 'ducktail') {
      const duck = new Mesh(new BoxGeometry(W * 2 - 0.3, 0.025, 0.26), paint);
      duck.position.set(0, shape.shoulder(deckU) + 0.02, shape.z(deckU));
      duck.rotation.x = 0.32;
      this.body.add(duck);
    } else if (tune.wing === 'gt') {
      const y = shape.shoulder(0.93);
      const z = shape.z(0.93);
      for (const sx of [-0.52, 0.52]) {
        const post = new Mesh(new BoxGeometry(0.03, 0.3, 0.14), carbon);
        post.position.set(sx, y + 0.13, z);
        this.body.add(post);
      }
      const blade = new Mesh(new BoxGeometry(1.6, 0.03, 0.32), carbon);
      blade.position.set(0, y + 0.29, z + 0.04);
      blade.rotation.x = -0.14;
      blade.castShadow = true;
      this.body.add(blade);
      for (const sx of [-0.81, 0.81]) {
        const plate = new Mesh(new BoxGeometry(0.015, 0.16, 0.38), carbon);
        plate.position.set(sx, y + 0.28, z + 0.04);
        this.body.add(plate);
      }
    }

    // Livery, following the body's top line.
    if (tune.livery === 'stripes') {
      const line: [number, number][] = [];
      for (let i = 0; i <= 60; i++) {
        const u = 0.01 + (0.98 * i) / 60;
        line.push([shape.z(u), shape.top(u) + 0.014]);
      }
      for (const x of [-0.27, 0.07]) this.body.add(new Mesh(ribbon(line, x, x + 0.2), decal));
    } else if (tune.livery === 'sideline') {
      for (const sx of [-1, 1]) {
        const band = new Mesh(new PlaneGeometry(car.length * 0.62, 0.07), decal);
        band.rotation.y = (sx * Math.PI) / 2;
        band.position.set(sx * (shape.halfWidth(0.5) + 0.016), (shape.bottom(0.5) + shape.shoulder(0.5)) / 2, shape.z(0.52));
        this.body.add(band);
      }
    } else if (tune.livery === 'roundel') {
      const tex = roundelTexture(tune.liveryColor, '27');
      const m = new MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.4 });
      for (const sx of [-1, 1]) {
        const r = new Mesh(new PlaneGeometry(0.5, 0.5), m);
        r.rotation.y = (sx * Math.PI) / 2;
        r.position.set(sx * (shape.halfWidth(0.48) + 0.016), (shape.bottom(0.48) + shape.shoulder(0.48)) / 2 + 0.03, shape.z(0.48));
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
    // Everything on the car casts a sun shadow (the ghost car does not).
    if (!this.ghost) this.body.traverse((o) => ((o as Mesh).isMesh ? ((o as Mesh).castShadow = true) : undefined));
    if (this.ghost) this.makeGhost();
  }

  /** Night: lamps glow. Day: lenses only. */
  night = false;

  /** Two real spot lights for driving at night (skipped in the garage). */
  enableHeadlights(): void {
    this.night = true;
    this.headMat.emissiveIntensity = 2;
    if (this.lights.length) return;
    for (const sx of [-0.56, 0.56]) {
      const l = new SpotLight('#fff1dc', 60, 70, 0.42, 0.55, 1.6);
      const sh = this.shape;
      l.position.set(sx, sh ? sh.shoulder(0.02) - 0.08 : 0.2, sh ? sh.frontZ - 0.05 : -2.2);
      l.target.position.set(sx * 1.6, -0.8, -20);
      this.lights.push(l);
      this.body.add(l, l.target);
    }
  }

  setBrakeLights(on: boolean): void {
    this.tailMat.emissiveIntensity = on ? 2.2 : this.night ? 0.8 : 0.12;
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
