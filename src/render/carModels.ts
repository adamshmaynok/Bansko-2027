import { Box3, Float32BufferAttribute, Group, Material, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Object3D, PropertyBinding, Raycaster, Vector3 } from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CarId, CarSpec } from '../tuning/carSpec';
import { stockTyreRadius } from '../tuning/carSpec';

/**
 * Downloaded 3D car models (glTF). The game keeps its own physics-driven
 * wheels, so a model's wheels are hidden; its body is scaled and placed so
 * that its wheel centres sit exactly on the physics axles.
 */
export interface ModelDef {
  url: string;
  /** The exact credit line the licence asks for. */
  credit: string;
  /** Short on-screen version of the credit. */
  shortCredit: string;
  /** Nodes that hold the model's own wheels (one per wheel; any order). */
  wheelNodes: string[];
  /** Further nodes to hide with the wheels (rims, brakes…). */
  hideNodes: string[];
  /** Which model axis points to the front of the car. */
  forward: '+x' | '-x' | '+z' | '-z';
  /** Material names → what they are, so paint colour and lamps work. */
  paint: string[];
  glass: string[];
  tail: string[];
  head: string[];
  /** The model already carries number plates. */
  hasPlates?: boolean;
}

export const MODELS: Partial<Record<CarId, ModelDef>> = {
  octavia: {
    url: 'models/octavia-rs/scene.gltf',
    credit:
      'This work is based on "low-poly Škoda Octavia RS 2020" (https://sketchfab.com/3d-models/low-poly-skoda-octavia-rs-2020-d567807ce57e415ba9a1ffdf07e0cf5b) by D_U (https://sketchfab.com/DU1701) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)',
    shortCredit: 'Car model: "low-poly Škoda Octavia RS 2020" by D_U, CC BY 4.0',
    wheelNodes: ['2_1', '2.1_3', '2.2_5', '2.3_7'],
    hideNodes: ['3.001_2', '3.002_4', '3.003_6', '3.004_8'],
    forward: '-x',
    paint: ['material_2', 'material'], // body panels and wings/skirts (black in the original)
    glass: ['material_6', 'material_7'],
    tail: ['material_9'],
    head: [],
    hasPlates: true,
  },
};

const cache = new Map<string, Promise<GLTF>>();

export function loadModel(def: ModelDef): Promise<GLTF> {
  let p = cache.get(def.url);
  if (!p) {
    p = new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}${def.url}`);
    cache.set(def.url, p);
  }
  return p;
}

export interface FittedModel {
  object: Group;
  /** Top surface height (body frame) along the car, u = 0 front … 1 rear. */
  top(u: number): number;
  bottom(u: number): number;
  halfWidth(u: number): number;
  z(u: number): number;
  frontZ: number;
  rearZ: number;
  /** Where the body surface is at height y, coming from the front (or the rear). */
  surfaceZ(y: number, fromFront: boolean): number;
}

/**
 * Place a model in the car's body frame (origin at the CG, −Z forward):
 * turn it so its front faces −Z, scale it so its wheelbase is the real
 * one, and move it so its front wheels sit on the physics front axle.
 */
export function fitModel(gltf: GLTF, def: ModelDef, car: CarSpec, mats: { paint: Material; glass: Material; tail: Material; head: Material }): FittedModel {
  const scene = gltf.scene.clone(true);
  const turn = new Group();
  turn.add(scene);
  turn.rotation.y = { '-x': -Math.PI / 2, '+x': Math.PI / 2, '-z': 0, '+z': Math.PI }[def.forward];
  const object = new Group();
  object.add(turn);
  object.updateMatrixWorld(true);

  // The glTF loader rewrites node names ("2.1_3" becomes "21_3"), so look them up the same way.
  const node = (name: string): Object3D | undefined => scene.getObjectByName(PropertyBinding.sanitizeNodeName(name));
  // Wheel centres in the turned frame.
  const centres: Vector3[] = [];
  for (const name of def.wheelNodes) {
    const n = node(name);
    if (!n) continue;
    centres.push(new Box3().setFromObject(n).getCenter(new Vector3()));
  }
  for (const name of [...def.wheelNodes, ...def.hideNodes]) {
    const n = node(name);
    if (n) n.visible = false;
  }
  if (centres.length === 4) {
    centres.sort((a, b) => a.z - b.z); // front pair first (most negative z)
    const front = centres[0].clone().add(centres[1]).multiplyScalar(0.5);
    const rear = centres[2].clone().add(centres[3]).multiplyScalar(0.5);
    const scale = car.wheelbase / front.distanceTo(rear);
    turn.scale.setScalar(scale);
    // After scaling, put the front axle centre on the physics front axle.
    const a = (1 - car.frontWeight) * car.wheelbase;
    const target = new Vector3(0, stockTyreRadius(car) - car.cgHeight, -a);
    turn.position.copy(target).sub(front.multiplyScalar(scale));
  }

  // Materials: our paint (so the garage colour works), glass and lamps.
  scene.traverse((o: Object3D) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    const src = m.material as MeshStandardMaterial;
    const name = src.name;
    if (def.paint.includes(name)) {
      // The paint shader multiplies by vertex colour (it darkens wheel wells on
      // the built bodies); give model parts plain white so they keep the colour.
      if (!m.geometry.getAttribute('color')) {
        m.geometry = m.geometry.clone();
        const n = m.geometry.getAttribute('position').count;
        m.geometry.setAttribute('color', new Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3));
      }
      m.material = mats.paint;
    }
    else if (def.glass.includes(name)) m.material = mats.glass;
    else if (def.tail.includes(name)) m.material = mats.tail;
    else if (def.head.includes(name)) m.material = mats.head;
    else {
      // Keep the model's own colour, upgraded to a car-like finish.
      const k = new MeshPhysicalMaterial({ color: src.color, metalness: src.metalness ?? 0, roughness: Math.max(0.2, src.roughness ?? 0.5), clearcoat: 0.3 });
      k.name = name;
      m.material = k;
    }
  });

  // Probe the body's shape (for placing lips, wings, stripes and plates).
  object.updateMatrixWorld(true);
  const box = new Box3().setFromObject(object);
  const frontZ = box.min.z;
  const rearZ = box.max.z;
  const zOf = (u: number): number => frontZ + u * (rearZ - frontZ);
  const ray = new Raycaster();
  const hitY = (z: number, fromAbove: boolean): number => {
    ray.set(new Vector3(0, fromAbove ? box.max.y + 1 : box.min.y - 1, z), new Vector3(0, fromAbove ? -1 : 1, 0));
    const h = ray.intersectObject(object, true).find((x) => x.object.visible);
    return h ? h.point.y : fromAbove ? box.max.y : box.min.y;
  };
  const hitX = (z: number, y: number): number => {
    ray.set(new Vector3(box.max.x + 1, y, z), new Vector3(-1, 0, 0));
    const h = ray.intersectObject(object, true).find((x) => x.object.visible);
    return h ? h.point.x : box.max.x;
  };
  const N = 40;
  const tops: number[] = [];
  const bottoms: number[] = [];
  const widths: number[] = [];
  for (let i = 0; i <= N; i++) {
    const z = zOf(Math.min(0.995, Math.max(0.005, i / N)));
    tops.push(hitY(z, true));
    bottoms.push(hitY(z, false));
    widths.push(hitX(z, (tops[i] + bottoms[i]) / 2));
  }
  const sample = (arr: number[]) => (u: number): number => {
    const f = Math.min(N, Math.max(0, u * N));
    const i = Math.min(N - 1, Math.floor(f));
    return arr[i] + (arr[i + 1] - arr[i]) * (f - i);
  };
  const surfaceZ = (y: number, fromFront: boolean): number => {
    ray.set(new Vector3(0, y, fromFront ? box.min.z - 1 : box.max.z + 1), new Vector3(0, 0, fromFront ? 1 : -1));
    const h = ray.intersectObject(object, true).find((x) => x.object.visible);
    return h ? h.point.z : fromFront ? box.min.z : box.max.z;
  };
  return { object, top: sample(tops), bottom: sample(bottoms), halfWidth: sample(widths), z: zOf, frontZ, rearZ, surfaceZ };
}
