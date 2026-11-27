import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  EquirectangularReflectionMapping,
  Fog,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PCFSoftShadowMap,
  PMREMGenerator,
  PlaneGeometry,
  Quaternion,
  Scene,
  SRGBColorSpace,
  Shape,
  ShapeGeometry,
  Vector2,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { loadSkyHdr, photoImage, photoTexture } from './assets';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Terrain } from '../track/terrain';
import type { Track } from '../track/track';
import { strip } from './trackScene';
import {
  checkerTexture,
  dayKerbTexture,
  dayRoadTexture,
  facadeTexture,
  pavementTexture,
  rng,
  signTexture,
  streetSignTexture,
} from './textures';

/** Everything the town needs from the map file. */
export interface TownData {
  buildings: { p: [number, number][]; h: number | null }[];
  streets: [number, number][][];
  greens: { k: 'forest' | 'park' | 'orchard'; p: [number, number][] }[];
  signs: { i: number; he: string; en: string; ar: string }[];
  satellite?: { zoom: number; x0: number; y0: number; nx: number; ny: number; origin: [number, number] };
}

export interface DayWorld {
  scene: Scene;
  /** Our map-built stand-ins (terrain, buildings, trees, side streets, lamps). */
  standIns: Object3D[];
  /** A corridor around the road (for flattening other ground, e.g. Google's 3D city, under it). */
  roadShape: Mesh;
  /** Keep the sun's shadow map centred on the car. */
  follow(target: Vector3): void;
  /** A sky-only scene, for building reflections (environment map). */
  skyScene: Scene;
}

// Afternoon sun from the south-west, as it falls on the Galilee hills.
const SUN_DIR = new Vector3(-0.55, 0.62, 0.56).normalize();
const PAVEMENT = 0.12; // m: kerb height of the pavement (also in Track.surfaceAt)

/**
 * Ma'alot-Tarshiha by day. Real geometry from the map file (streets,
 * building footprints, green areas, terrain, satellite colours), dressed
 * the way the town looks: pale stone and plaster apartment blocks with
 * solar water heaters on flat roofs, red-tiled houses, Aleppo pines and
 * cypresses, painted kerbs, paved pavements with railings, and
 * trilingual street signs.
 */
export function buildDayTown(renderer: WebGLRenderer, track: Track, terrain: Terrain, data: TownData, townName: { he: string; ar: string; en: string }): DayWorld {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;

  const scene = new Scene();
  scene.fog = new Fog("#a9c3e0", 450, 2400);
  const sunDir = SUN_DIR.clone();
  const sky = makeSky();
  scene.add(sky);
  scene.add(new HemisphereLight('#d6e6ff', '#8b7b62', 1.4));
  const sun = new DirectionalLight('#fff3df', 4.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -70;
  sc.right = sc.top = 70;
  sc.near = 10;
  sc.far = 400;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  const standIns: Object3D[] = [ground(terrain, data.satellite), dayLamps(track), streets(data.streets, terrain), houses(data.buildings, terrain), trees(track, terrain, data.greens)];
  scene.add(...standIns);
  // Pavements stay in both cities: with Google's 3D city they cover the flattened ground beside the road.
  scene.add(...addRoad(scene, track));
  scene.add(railings(track));
  scene.add(streetSigns(track, data.signs));
  scene.add(gantry(track, townName));

  const skyScene = new Scene();
  skyScene.add(makeSky());

  // Swap the procedural sky for the real sky photograph once it has loaded:
  // background, reflections, sun direction and haze colour all come from it.
  loadSkyHdr()
    .then((hdr) => {
      hdr.texture.mapping = EquirectangularReflectionMapping;
      const pmrem = new PMREMGenerator(renderer);
      scene.environment = pmrem.fromEquirectangular(hdr.texture).texture;
      scene.environmentIntensity = 1;
      scene.background = hdr.texture;
      scene.remove(sky);
      // Keep the sun a little above the photo's sun if it is very low, so streets are not all shadow.
      sunDir.copy(hdr.sunDirection);
      if (sunDir.y < 0.45) sunDir.setY(0.45).normalize();
      const [r, g, b] = hdr.horizon;
      const k = 0.55 / Math.max(r, g, b, 1e-3);
      (scene.fog as Fog).color.setRGB(r * k, g * k, b * k);
      pmrem.dispose();
    })
    .catch(() => undefined); // offline: keep the procedural sky

  // The corridor Google's mesh gets pressed flat in: road, kerbs, and out past the
  // railings, like a cutting through the hillside. 15 cm under our road surface.
  const corridor = track.wallOffset + 3;
  const roadShape = strip(track, -corridor, corridor, 1, 1, new MeshStandardMaterial(), 8);
  roadShape.geometry.translate(0, -0.15, 0);

  return {
    scene,
    skyScene,
    standIns,
    roadShape,
    follow(target: Vector3): void {
      sun.position.copy(target).addScaledVector(sunDir, 180);
      sun.target.position.copy(target);
    },
  };
}

function makeSky(): Sky {
  const sky = new Sky();
  sky.scale.setScalar(4500);
  const u = sky.material.uniforms;
  u.turbidity.value = 2.2;
  u.rayleigh.value = 3.0;
  u.mieCoefficient.value = 0.003;
  u.mieDirectionalG.value = 0.82;
  u.sunPosition.value.copy(SUN_DIR);
  return sky;
}

/* ------------------------------------------------------------------ Ground -- */

const LAT0 = 33.0175;
const LON0 = 35.27;
const KX = Math.cos((LAT0 * Math.PI) / 180) * 111320;
const KZ = 110540;

/** Terrain mesh coloured with Sentinel-2 imagery (real colours of the hills). */
function ground(terrain: Terrain, sat: TownData['satellite']): Mesh {
  const b = terrain.bounds;
  const step = 15;
  const nx = Math.floor((b.x1 - b.x0) / step) + 1;
  const nz = Math.floor((b.z1 - b.z0) / step) + 1;
  const pos = new Float32Array(nx * nz * 3);
  const uv = new Float32Array(nx * nz * 2);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = b.x0 + i * step;
      const z = b.z0 + j * step;
      const k = j * nx + i;
      pos.set([x, terrain.heightAt(x, z) - 0.05, z], k * 3);
      if (sat) {
        // Local metres → latitude/longitude → Web Mercator tile coordinates.
        const lat = LAT0 - z / KZ;
        const lon = LON0 + x / KX;
        const n = 2 ** sat.zoom;
        const fx = ((lon + 180) / 360) * n;
        const la = (lat * Math.PI) / 180;
        const fy = ((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2) * n;
        uv.set([(fx - sat.x0) / sat.nx, 1 - (fy - sat.y0) / sat.ny], k * 2);
      }
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      idx.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mat = new MeshStandardMaterial({ color: '#7d7a5e', roughness: 1 });
  if (sat) loadSatellite(sat, mat);
  const m = new Mesh(g, mat);
  m.receiveShadow = true;
  return m;
}

/** Stitch the satellite tiles into one canvas texture once they have loaded. */
function loadSatellite(sat: NonNullable<TownData['satellite']>, mat: MeshStandardMaterial): void {
  const c = document.createElement('canvas');
  c.width = sat.nx * 256;
  c.height = sat.ny * 256;
  const ctx = c.getContext('2d');
  if (!ctx) return;
  let pending = sat.nx * sat.ny;
  const done = (): void => {
    if (--pending > 0) return;
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 8;
    mat.map = tex;
    mat.color.setScalar(1.35); // 10 m imagery is a little dark under direct sun
    mat.needsUpdate = true;
  };
  for (let j = 0; j < sat.ny; j++) {
    for (let i = 0; i < sat.nx; i++) {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, i * 256, j * 256);
        done();
      };
      img.onerror = done;
      img.src = `${import.meta.env.BASE_URL}sat/${sat.zoom}_${sat.x0 + i}_${sat.y0 + j}.jpg`;
    }
  }
}

/* -------------------------------------------------------------------- Road -- */

/** Adds the road and kerbs; returns the pavements (stand-ins for the real ones). */
function addRoad(scene: Scene, track: Track): Mesh[] {
  const roadMat = new MeshStandardMaterial({ map: dayRoadTexture(), roughness: 0.9 });
  // Photo asphalt under the paint, with its normal and roughness maps (2 m tiles).
  photoImage('road_diff.jpg').then((img) => {
    roadMat.map = dayRoadTexture(img);
    roadMat.needsUpdate = true;
  }).catch(() => undefined);
  Promise.all([photoTexture('road_nor.jpg', 4, 8), photoTexture('road_rough.jpg', 4, 8)]).then(([n, r]) => {
    roadMat.normalMap = n;
    roadMat.roughnessMap = r;
    roadMat.roughness = 1;
    roadMat.needsUpdate = true;
  }).catch(() => undefined);
  const road = strip(track, -track.halfWidth, track.halfWidth, 14, 28, roadMat, 4);
  const kerbMat = new MeshStandardMaterial({ map: dayKerbTexture(), roughness: 0.8 });
  const paveMat = new MeshStandardMaterial({ map: pavementTexture(), roughness: 0.95 });
  Promise.all([photoTexture('pavement_diff.jpg'), photoTexture('pavement_nor.jpg'), photoTexture('pavement_rough.jpg')]).then(([d, n, r]) => {
    paveMat.map = d;
    paveMat.normalMap = n;
    paveMat.roughnessMap = r;
    paveMat.roughness = 1;
    paveMat.needsUpdate = true;
  }).catch(() => undefined);
  const k0 = track.halfWidth;
  const k1 = track.halfWidth + track.kerbWidth;
  const outer = track.wallOffset + 2.6;
  // Our road surfaces win ties with any ground drawn at nearly the same height
  // (Google's 3D city is pressed flat just under them).
  for (const m of [roadMat, kerbMat, paveMat]) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = -2;
    m.polygonOffsetUnits = -4;
  }
  const parts = [road, strip(track, k0, k1, 1, 2, kerbMat, 1), strip(track, -k1, -k0, 1, 2, kerbMat, 1), kerbFace(track, k1, kerbMat), kerbFace(track, -k1, kerbMat)];
  const pavements = [strip(track, k1, outer, 2.5, 2.5, paveMat, 2), strip(track, -outer, -k1, 2.5, 2.5, paveMat, 2)];
  for (const p of [...parts, ...pavements]) p.receiveShadow = true;
  scene.add(...parts);
  return pavements;
}

/** The vertical face of the pavement kerb. */
function kerbFace(track: Track, lateral: number, mat: MeshStandardMaterial): Mesh {
  const pos: number[] = [];
  const uv: number[] = [];
  const p = new Vector3();
  const rows = Math.ceil(track.count / 2) + 1;
  for (let r = 0; r < rows; r++) {
    const s = Math.min(r * 2, track.count) * track.ds;
    track.point(s, lateral, p);
    const base = track.baseHeight(s);
    pos.push(p.x, base, p.z, p.x, base + PAVEMENT, p.z);
    uv.push(0, s / 2, 1, s / 2);
  }
  const idx: number[] = [];
  for (let r = 0; r < rows - 1; r++) {
    const a = r * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new Mesh(g, new MeshStandardMaterial({ map: mat.map, roughness: 0.8, side: DoubleSide }));
}

/** Pedestrian railings along the pavement, where the physics has its barrier. */
function railings(track: Track): Group {
  const g = new Group();
  const metal = new MeshStandardMaterial({ color: '#56625a', metalness: 0.6, roughness: 0.45 });
  const spacing = 2.4;
  const n = Math.floor(track.length / spacing);
  const posts = new InstancedMesh(new BoxGeometry(0.05, 1.0, 0.05).translate(0, 0.5, 0), metal, n * 2);
  const m = new Matrix4();
  const q = new Quaternion();
  const one = new Vector3(1, 1, 1);
  const p = new Vector3();
  let k = 0;
  for (let i = 0; i < n; i++) {
    for (const side of [-1, 1]) {
      const s = i * spacing;
      track.point(s, side * track.wallOffset, p);
      m.compose(p, q, one);
      posts.setMatrixAt(k++, m);
    }
  }
  posts.castShadow = true;
  g.add(posts);
  for (const side of [-1, 1]) {
    for (const h of [0.55, 0.97]) {
      const pos: number[] = [];
      const rows = Math.ceil(track.count / 2) + 1;
      for (let r = 0; r < rows; r++) {
        const s = Math.min(r * 2, track.count) * track.ds;
        track.point(s, side * track.wallOffset, p);
        pos.push(p.x, p.y + h - 0.025, p.z, p.x, p.y + h + 0.025, p.z);
      }
      const idx: number[] = [];
      for (let r = 0; r < rows - 1; r++) {
        const a = r * 2;
        idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const rail = new Mesh(geo, new MeshStandardMaterial({ color: '#56625a', metalness: 0.6, roughness: 0.45, side: DoubleSide }));
      rail.castShadow = true;
      g.add(rail);
    }
  }
  return g;
}

/** Street lamps, switched off for the day. */
function dayLamps(track: Track): Group {
  const g = new Group();
  const spacing = 34;
  const n = Math.floor(track.length / spacing);
  const pole = mergeGeometries([
    new CylinderGeometry(0.08, 0.11, 8, 8).translate(0, 4, 0),
    new BoxGeometry(0.1, 0.1, 2.6).translate(0, 7.9, 1.2),
    new BoxGeometry(0.45, 0.14, 0.8).translate(0, 7.8, 2.4),
  ]);
  const poles = new InstancedMesh(pole, new MeshStandardMaterial({ color: '#8d9196', metalness: 0.6, roughness: 0.4 }), n);
  const m = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const p = new Vector3();
  const one = new Vector3(1, 1, 1);
  for (let k = 0; k < n; k++) {
    const s = k * spacing;
    const side = k % 2 ? 1 : -1;
    track.point(s, side * (track.wallOffset + 0.7), p);
    const i = track.wrap(Math.round(s / track.ds));
    q.setFromAxisAngle(up, Math.atan2(-track.rightX(i) * side, -track.rightZ(i) * side));
    m.compose(p, q, one);
    poles.setMatrixAt(k, m);
  }
  poles.castShadow = true;
  g.add(poles);
  return g;
}

/** The rest of the street network, drawn as asphalt on the terrain. */
function streets(list: [number, number][][], terrain: Terrain): Mesh {
  const pos: number[] = [];
  const half = 3.6;
  for (const line of list) {
    for (let i = 1; i < line.length; i++) {
      const [x0, z0] = line[i - 1];
      const [x1, z1] = line[i];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 0.01) continue;
      const ux = (x1 - x0) / len;
      const uz = (z1 - z0) / len;
      const nx = -uz * half;
      const nz = ux * half;
      const ax = x0 - ux * half;
      const az = z0 - uz * half;
      const bx = x1 + ux * half;
      const bz = z1 + uz * half;
      const ya = terrain.heightAt(ax, az) + 0.04;
      const yb = terrain.heightAt(bx, bz) + 0.04;
      pos.push(ax + nx, ya, az + nz, bx + nx, yb, bz + nz, bx - nx, yb, bz - nz);
      pos.push(ax + nx, ya, az + nz, bx - nx, yb, bz - nz, ax - nx, ya, az - nz);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.computeVertexNormals();
  const m = new Mesh(g, new MeshStandardMaterial({ color: '#5d5e61', roughness: 0.95, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.receiveShadow = true;
  return m;
}

/* --------------------------------------------------------------- Buildings -- */

const FACADES: [string, boolean][] = [
  ['#e9e2d0', false], // cream plaster
  ['#efeeea', false], // white plaster
  ['#d8c49e', true], // pale limestone cladding
  ['#e0cdb3', true], // pinkish stone
  ['#d2d1cb', false], // light grey render
];

function polygonArea(pts: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[(i + 1) % pts.length];
    a += x0 * z1 - x1 * z0;
  }
  return Math.abs(a) / 2;
}

/**
 * Real building footprints. Small houses get red-tiled hip roofs; flat-roofed
 * blocks get the solar water heaters you see on nearly every roof in Israel.
 */
function houses(list: TownData['buildings'], terrain: Terrain): Group {
  const g = new Group();
  const r = rng(17);
  const tex = FACADES.map(([c, stone], i) => facadeTexture(31 + i, c, stone));
  const walls: { pos: number[]; uv: number[] }[] = FACADES.map(() => ({ pos: [], uv: [] }));
  const flatRoofs: BufferGeometry[] = [];
  const tileRoofs: BufferGeometry[] = [];
  const heaters: { x: number; y: number; z: number; yaw: number }[] = [];
  for (const b of list) {
    const pts = b.p;
    if (pts.length < 3) continue;
    const area = polygonArea(pts);
    const small = area < 220;
    const floors = b.h ? Math.max(1, Math.round(b.h / 3)) : small ? 1 + Math.floor(r() * 2) : 2 + Math.floor(r() * 3);
    const h = b.h ?? floors * 3 + 0.6;
    const base = Math.min(...pts.map(([x, z]) => terrain.heightAt(x, z))) - 0.3;
    const top = base + h + 0.3;
    const v = Math.floor(r() * FACADES.length);
    const w = walls[v];
    let u = r() * 12;
    for (let i = 0; i < pts.length; i++) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[(i + 1) % pts.length];
      const len = Math.hypot(x1 - x0, z1 - z0);
      w.pos.push(x0, base, z0, x1, base, z1, x1, top, z1, x0, base, z0, x1, top, z1, x0, top, z0);
      const u0 = u / 12;
      const u1 = (u + len) / 12;
      const vTop = (top - base) / 12;
      w.uv.push(u0, 0, u1, 0, u1, vTop, u0, 0, u1, vTop, u0, vTop);
      u += len;
    }
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const shape = new Shape(pts.map(([x, z]) => new Vector2(x, -z)));
    const roof = new ShapeGeometry(shape);
    roof.rotateX(-Math.PI / 2);
    roof.translate(0, top, 0);
    if (small && r() < 0.55) {
      // Hip roof: every footprint corner rises to a ridge point over the centre.
      const ridge = 1.4 + Math.sqrt(area) * 0.08;
      const pos: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const [x0, z0] = pts[i];
        const [x1, z1] = pts[(i + 1) % pts.length];
        pos.push(x0, top, z0, x1, top, z1, cx, top + ridge, cz);
      }
      const rg = new BufferGeometry();
      rg.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
      // Planar UVs in 2.5 m units, so the clay tiles keep their real size.
      const uv: number[] = [];
      for (let q = 0; q < pos.length; q += 3) uv.push(pos[q] / 2.5, (pos[q + 2] + pos[q + 1] * 0.6) / 2.5);
      rg.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
      rg.computeVertexNormals();
      tileRoofs.push(rg);
    } else {
      flatRoofs.push(roof);
      // One heater per ~120 m² of roof, facing south.
      const count = Math.min(6, Math.max(1, Math.round(area / 120)));
      for (let k = 0; k < count; k++) {
        const p = pts[Math.floor(r() * pts.length)];
        heaters.push({ x: cx + (p[0] - cx) * 0.45 * r(), y: top, z: cz + (p[1] - cz) * 0.45 * r(), yaw: (r() - 0.5) * 0.3 });
      }
    }
  }
  FACADES.forEach((_, k) => {
    const d = walls[k];
    if (!d.pos.length) return;
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(d.pos), 3));
    geo.setAttribute('uv', new BufferAttribute(new Float32Array(d.uv), 2));
    geo.computeVertexNormals();
    const mat = new MeshStandardMaterial({ map: tex[k], roughness: 0.92, side: DoubleSide });
    // Real plaster or stone relief on top of the painted facade (UV unit = 12 m).
    const stone = FACADES[k][1];
    Promise.all([photoTexture(stone ? 'stone_nor.jpg' : 'plaster_nor.jpg', stone ? 5 : 6), photoTexture(stone ? 'stone_rough.jpg' : 'plaster_rough.jpg', stone ? 5 : 6)]).then(([n, r]) => {
      mat.normalMap = n;
      mat.normalScale.setScalar(stone ? 0.8 : 0.6);
      mat.roughnessMap = r;
      mat.needsUpdate = true;
    }).catch(() => undefined);
    const mesh = new Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
  });
  if (flatRoofs.length) {
    const flatMat = new MeshStandardMaterial({ color: '#cbc6bb', roughness: 0.95, side: DoubleSide });
    Promise.all([photoTexture('plaster_nor.jpg', 1 / 3), photoTexture('plaster_rough.jpg', 1 / 3)]).then(([n, r]) => {
      flatMat.normalMap = n;
      flatMat.roughnessMap = r;
      flatMat.needsUpdate = true;
    }).catch(() => undefined);
    const m = new Mesh(mergeGeometries(flatRoofs), flatMat);
    m.receiveShadow = true;
    g.add(m);
  }
  if (tileRoofs.length) {
    const roofMat = new MeshStandardMaterial({ color: '#b0583a', roughness: 0.8, side: DoubleSide });
    Promise.all([photoTexture('roof_diff.jpg'), photoTexture('roof_nor.jpg'), photoTexture('roof_rough.jpg')]).then(([d, n, r]) => {
      roofMat.map = d;
      roofMat.normalMap = n;
      roofMat.roughnessMap = r;
      roofMat.color.set('#ffffff');
      roofMat.roughness = 1;
      roofMat.needsUpdate = true;
    }).catch(() => undefined);
    const m = new Mesh(mergeGeometries(tileRoofs), roofMat);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  g.add(solarHeaters(heaters));
  return g;
}

/** Solar water heater: a tilted collector panel and a white tank behind it. */
function solarHeaters(list: { x: number; y: number; z: number; yaw: number }[]): Group {
  const g = new Group();
  const panelGeo = new BoxGeometry(1.1, 0.06, 2.0).rotateX(-0.6).translate(0, 0.75, 0.2);
  const tankGeo = new CylinderGeometry(0.28, 0.28, 1.5, 12).rotateZ(Math.PI / 2).translate(0, 1.25, -0.55);
  const frameGeo = new BoxGeometry(1.0, 0.7, 0.06).translate(0, 0.35, -0.5);
  const panels = new InstancedMesh(panelGeo, new MeshStandardMaterial({ color: '#1d2a3a', metalness: 0.5, roughness: 0.25 }), list.length);
  const tanks = new InstancedMesh(tankGeo, new MeshStandardMaterial({ color: '#ecebe6', roughness: 0.6 }), list.length);
  const frames = new InstancedMesh(frameGeo, new MeshStandardMaterial({ color: '#9a9ea3', metalness: 0.5, roughness: 0.5 }), list.length);
  const m = new Matrix4();
  const q = new Quaternion();
  const one = new Vector3(1, 1, 1);
  const up = new Vector3(0, 1, 0);
  list.forEach((h, i) => {
    q.setFromAxisAngle(up, h.yaw);
    m.compose(new Vector3(h.x, h.y, h.z), q, one);
    panels.setMatrixAt(i, m);
    tanks.setMatrixAt(i, m);
    frames.setMatrixAt(i, m);
  });
  for (const x of [panels, tanks, frames]) {
    x.castShadow = true;
    g.add(x);
  }
  return g;
}

/* ------------------------------------------------------------------- Trees -- */

function pointInPolygon(x: number, z: number, pts: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i];
    const [xj, zj] = pts[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Aleppo pines and cypresses (the Galilee's common trees) and olive trees.
 * Placed inside the map's real woods, parks and orchards, plus a row of
 * street trees along the pavement.
 */
function trees(track: Track, terrain: Terrain, greens: TownData['greens']): Group {
  const r = rng(99);
  type T = { x: number; z: number; kind: 0 | 1 | 2; s: number };
  const list: T[] = [];
  const loc = { index: 0, s: 0, lateral: 0 };
  const clearOfRoad = (x: number, z: number): boolean => {
    const L = track.locate(x, z, loc);
    return Math.hypot(x - track.px[L.index], z - track.pz[L.index]) > track.wallOffset + 3.5;
  };
  for (const gr of greens) {
    const xs = gr.p.map((p) => p[0]);
    const zs = gr.p.map((p) => p[1]);
    const area = polygonArea(gr.p);
    const per = gr.k === 'forest' ? 45 : gr.k === 'orchard' ? 60 : 140;
    const n = Math.min(400, Math.round(area / per));
    for (let k = 0, tries = 0; k < n && tries < n * 4; tries++) {
      const x = Math.min(...xs) + r() * (Math.max(...xs) - Math.min(...xs));
      const z = Math.min(...zs) + r() * (Math.max(...zs) - Math.min(...zs));
      if (!pointInPolygon(x, z, gr.p) || !clearOfRoad(x, z)) continue;
      const kind: 0 | 1 | 2 = gr.k === 'orchard' ? 2 : gr.k === 'forest' ? (r() < 0.85 ? 0 : 1) : r() < 0.5 ? 0 : r() < 0.6 ? 1 : 2;
      list.push({ x, z, kind, s: 0.75 + r() * 0.55 });
      k++;
    }
  }
  // Street trees in the pavement beyond the railing.
  const p = new Vector3();
  for (let s = 6; s < track.length; s += 14 + r() * 10) {
    for (const side of [-1, 1]) {
      if (r() < 0.35) continue;
      track.point(s, side * (track.wallOffset + 1.6), p);
      list.push({ x: p.x, z: p.z, kind: r() < 0.6 ? 0 : 1, s: 0.6 + r() * 0.4 });
    }
  }

  const g = new Group();
  const trunkGeo = new CylinderGeometry(0.12, 0.2, 3, 6).translate(0, 1.5, 0);
  const pineGeo = new IcosahedronGeometry(2.6, 1).scale(1.25, 0.55, 1.25).translate(0, 4.6, 0);
  const cypressGeo = new ConeGeometry(0.9, 8, 8).translate(0, 5, 0);
  const oliveGeo = new IcosahedronGeometry(1.7, 1).scale(1.2, 0.8, 1.2).translate(0, 2.6, 0);
  const canopies = [pineGeo, cypressGeo, oliveGeo];
  const colours = [new Color('#3f5a32'), new Color('#2f4a2c'), new Color('#7d8a63')];
  const counts = [0, 0, 0];
  for (const t of list) counts[t.kind]++;
  const crowns = canopies.map((geo, i) => new InstancedMesh(geo, new MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, flatShading: true }), Math.max(1, counts[i])));
  const trunks = new InstancedMesh(trunkGeo, new MeshStandardMaterial({ color: '#5b4a3a', roughness: 1 }), Math.max(1, list.length));
  const used = [0, 0, 0];
  const m = new Matrix4();
  const q = new Quaternion();
  const sc = new Vector3();
  const pos = new Vector3();
  const up = new Vector3(0, 1, 0);
  const tint = new Color();
  list.forEach((t, i) => {
    pos.set(t.x, terrain.heightAt(t.x, t.z) + PAVEMENT, t.z);
    q.setFromAxisAngle(up, r() * Math.PI * 2);
    sc.setScalar(t.s);
    m.compose(pos, q, sc);
    trunks.setMatrixAt(i, m);
    const k = used[t.kind]++;
    crowns[t.kind].setMatrixAt(k, m);
    tint.copy(colours[t.kind]).offsetHSL(0, 0, (r() - 0.5) * 0.08);
    crowns[t.kind].setColorAt(k, tint);
  });
  for (const c of crowns) {
    c.count = used[crowns.indexOf(c)];
    c.castShadow = true;
    c.receiveShadow = true;
    g.add(c);
  }
  trunks.count = list.length;
  trunks.castShadow = true;
  g.add(trunks);
  return g;
}

/* ------------------------------------------------------------------- Signs -- */

/** A trilingual street-name sign where each street begins along the route. */
function streetSigns(track: Track, signs: TownData['signs']): Group {
  const g = new Group();
  const post = new MeshStandardMaterial({ color: '#7c8085', metalness: 0.6, roughness: 0.4 });
  let last = '';
  const p = new Vector3();
  for (const s of signs) {
    if (s.he === last) continue;
    last = s.he;
    const dist = s.i * 8 + 6;
    track.point(dist, track.wallOffset + 0.9, p);
    const sign = new Group();
    sign.position.set(p.x, track.baseHeight(dist) + PAVEMENT, p.z);
    sign.rotation.y = track.yawAt(dist) + Math.PI; // face oncoming traffic
    const pole = new Mesh(new CylinderGeometry(0.04, 0.04, 2.6, 8).translate(0, 1.3, 0), post);
    pole.castShadow = true;
    const plate = new Mesh(new PlaneGeometry(1.5, 0.56), new MeshStandardMaterial({ map: streetSignTexture(s.he, s.ar, s.en), roughness: 0.5, side: DoubleSide }));
    plate.position.set(0, 2.45, 0.05);
    plate.castShadow = true;
    sign.add(pole, plate);
    g.add(sign);
  }
  return g;
}

/** Start/finish gantry with the town name in Hebrew, Arabic and English. */
function gantry(track: Track, name: { he: string; ar: string; en: string }): Object3D {
  const g = new Group();
  const p = new Vector3();
  track.point(0, 0, p);
  const yaw = track.yawAt(0);
  const line = new Mesh(new PlaneGeometry(track.halfWidth * 2, 1.2).rotateX(-Math.PI / 2), new MeshStandardMaterial({ map: checkerTexture(), roughness: 0.8 }));
  line.position.set(p.x, p.y + 0.012, p.z);
  line.rotation.y = yaw;
  line.receiveShadow = true;
  g.add(line);
  const frame = new Group();
  frame.position.set(p.x, track.baseHeight(0), p.z);
  frame.rotation.y = yaw;
  const steel = new MeshStandardMaterial({ color: '#d8dade', metalness: 0.5, roughness: 0.4 });
  for (const sx of [-1, 1]) {
    const leg = new Mesh(new BoxGeometry(0.4, 6.4, 0.4), steel);
    leg.position.set(sx * (track.wallOffset + 0.4), 3.2, 0);
    leg.castShadow = true;
    frame.add(leg);
  }
  const beam = new Mesh(new BoxGeometry(track.wallOffset * 2 + 1.4, 1.4, 0.5), steel);
  beam.position.set(0, 6.4, 0);
  beam.castShadow = true;
  frame.add(beam);
  const text = `${name.he}   ·   ${name.ar}   ·   ${name.en.toUpperCase()}`;
  const signMat = new MeshBasicMaterial({ map: signTexture(text, '#ffffff', '#1f3f8f', 1600, 110) });
  signMat.color.setScalar(0.92);
  for (const dz of [-0.26, 0.26]) {
    const sign = new Mesh(new PlaneGeometry(track.wallOffset * 2, 1.15), signMat);
    sign.position.set(0, 6.4, dz);
    if (dz < 0) sign.rotation.y = Math.PI;
    frame.add(sign);
  }
  g.add(frame);
  return g;
}
