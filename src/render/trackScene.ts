import {
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  FogExp2,
  Group,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  Scene,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  Vector2,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Terrain } from '../track/terrain';
import type { Track } from '../track/track';
import {
  checkerTexture,
  concreteTexture,
  gravelTexture,
  kerbTexture,
  lightPoolTexture,
  rng,
  roadTexture,
  signTexture,
  windowTexture,
} from './textures';

/**
 * Builds the night city around a Track. Everything is static and cheap:
 * light pools are textures, not lights, and the glow comes from the bloom
 * pass picking up emissive materials.
 */
/** Real-world scenery from map data: building footprints and the surrounding streets. */
export interface Scenery {
  buildings: { p: [number, number][]; h: number | null }[];
  streets: [number, number][][];
  terrain: Terrain;
}

export function buildTrackScene(track: Track, scenery?: Scenery): Scene {
  const scene = new Scene();
  scene.background = new Color('#05070d');
  scene.fog = new FogExp2('#0a0d16', 0.0042);
  scene.add(new HemisphereLight('#4a5a88', '#120d0a', 0.55));
  scene.add(sky());
  scene.add(scenery ? terrainMesh(scenery.terrain) : groundPlane());
  scene.add(strip(track, -track.halfWidth, track.halfWidth, 14, 28, new MeshStandardMaterial({ map: roadTexture(), roughness: 0.82, metalness: 0 }), 4));
  const kerb = new MeshStandardMaterial({ map: kerbTexture(), roughness: 0.7 });
  scene.add(strip(track, track.halfWidth, track.halfWidth + track.kerbWidth, 1, 2, kerb, 1));
  scene.add(strip(track, -track.halfWidth - track.kerbWidth, -track.halfWidth, 1, 2, kerb, 1));
  const gravel = new MeshStandardMaterial({ map: gravelTexture(), roughness: 1 });
  scene.add(strip(track, track.halfWidth + track.kerbWidth, track.wallOffset, 2, 2, gravel, 1));
  scene.add(strip(track, -track.wallOffset, -track.halfWidth - track.kerbWidth, 2, 2, gravel, 1));
  scene.add(walls(track));
  scene.add(lamps(track));
  if (scenery) {
    scene.add(sideStreets(scenery.streets, scenery.terrain));
    scene.add(footprints(scenery.buildings, scenery.terrain));
  } else {
    scene.add(buildings(track));
  }
  scene.add(startLine(track));
  return scene;
}

/** A ribbon along the track between two lateral offsets, following the road height. */
export function strip(track: Track, l0: number, l1: number, uSpan: number, vSpan: number, mat: MeshStandardMaterial, cols: number): Mesh {
  const step = 2;
  const rows = Math.ceil(track.count / step) + 1;
  const pos = new Float32Array(rows * (cols + 1) * 3);
  const uv = new Float32Array(rows * (cols + 1) * 2);
  const p = new Vector3();
  for (let r = 0; r < rows; r++) {
    const s = Math.min(r * step, track.count) * track.ds;
    for (let c = 0; c <= cols; c++) {
      const lat = l0 + ((l1 - l0) * c) / cols;
      track.point(s, lat, p);
      const k = r * (cols + 1) + c;
      pos.set([p.x, p.y + 0.002, p.z], k * 3);
      uv.set([(lat - l0) / uSpan, s / vSpan], k * 2);
    }
  }
  const idx: number[] = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c;
      const b = a + cols + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new Mesh(g, mat);
}

function groundPlane(): Mesh {
  const m = new Mesh(new PlaneGeometry(4000, 4000), new MeshStandardMaterial({ color: '#0d0f13', roughness: 1 }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = -0.06;
  return m;
}

/** The real hills: a 15 m mesh over the elevation grid. */
function terrainMesh(terrain: Terrain): Mesh {
  const b = terrain.bounds;
  const step = 15;
  const nx = Math.floor((b.x1 - b.x0) / step) + 1;
  const nz = Math.floor((b.z1 - b.z0) / step) + 1;
  const pos = new Float32Array(nx * nz * 3);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = b.x0 + i * step;
      const z = b.z0 + j * step;
      pos.set([x, terrain.heightAt(x, z), z], (j * nx + i) * 3);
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
  g.setIndex(idx);
  g.computeVertexNormals();
  return new Mesh(g, new MeshStandardMaterial({ color: '#1c1f1a', roughness: 1 }));
}

function sky(): Mesh {
  const mat = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {},
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying vec3 vDir;
      void main(){
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 horizon = vec3(0.16, 0.10, 0.14);
        vec3 zenith = vec3(0.01, 0.015, 0.035);
        vec3 c = mix(horizon, zenith, pow(h, 0.45));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const m = new Mesh(new SphereGeometry(1800, 24, 12), mat);
  m.renderOrder = -1;
  return m;
}

function walls(track: Track): Group {
  const g = new Group();
  const mat = new MeshStandardMaterial({ map: concreteTexture(), roughness: 0.9, side: DoubleSide });
  for (const side of [-1, 1]) {
    const step = 2;
    const rows = Math.ceil(track.count / step) + 1;
    const pos: number[] = [];
    const uv: number[] = [];
    const p = new Vector3();
    for (let r = 0; r < rows; r++) {
      const s = Math.min(r * step, track.count) * track.ds;
      track.point(s, side * track.wallOffset, p);
      pos.push(p.x, p.y - 0.05, p.z, p.x, p.y + 0.95, p.z);
      uv.push(s / 4, 0, s / 4, 1);
    }
    const idx: number[] = [];
    for (let r = 0; r < rows - 1; r++) {
      const a = r * 2;
      if (side > 0) idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      else idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    g.add(new Mesh(geo, mat));
  }
  return g;
}

function lamps(track: Track): Group {
  const g = new Group();
  const spacing = 34;
  const n = Math.floor(track.length / spacing);
  const poleGeo = new CylinderGeometry(0.09, 0.12, 8, 6).translate(0, 4, 0);
  const armGeo = new BoxGeometry(0.12, 0.12, 2.6).translate(0, 7.9, 1.2);
  const headGeo = new BoxGeometry(0.5, 0.12, 0.9).translate(0, 7.8, 2.4);
  const poles = new InstancedMesh(mergeGeometries([poleGeo, armGeo]), new MeshStandardMaterial({ color: '#2a2c31', roughness: 0.6, metalness: 0.5 }), n);
  const heads = new InstancedMesh(headGeo, new MeshBasicMaterial({ color: new Color(4.0, 2.3, 1.0) }), n);
  const poolMat = new MeshBasicMaterial({ map: lightPoolTexture(), transparent: true, blending: AdditiveBlending, depthWrite: false });
  const pools = new InstancedMesh(new PlaneGeometry(18, 18).rotateX(-Math.PI / 2), poolMat, n);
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
    // Arm points across the road: rotate +Z onto the inward normal.
    const ix = -track.rightX(i) * side;
    const iz = -track.rightZ(i) * side;
    q.setFromAxisAngle(up, Math.atan2(ix, iz));
    m.compose(p.setY(track.baseHeight(s)), q, one);
    poles.setMatrixAt(k, m);
    heads.setMatrixAt(k, m);
    track.point(s, side * (track.wallOffset - 3.3), p);
    m.compose(p.setY(p.y + 0.03), q.identity(), one);
    pools.setMatrixAt(k, m);
  }
  pools.renderOrder = 2;
  g.add(poles, heads, pools);
  return g;
}

function buildings(track: Track): Group {
  const g = new Group();
  const r = rng(42);
  const variants = [windowTexture(1, true), windowTexture(2, false), windowTexture(3, true)];
  const buckets: BufferGeometry[][] = variants.map(() => []);
  const neon: BufferGeometry[] = [];
  const p = new Vector3();
  const placed: { x: number; z: number; rad: number }[] = [];
  const clearance = track.wallOffset + 5;
  for (let s = 0; s < track.length; s += 15) {
    for (const side of [-1, 1]) {
      if (r() < 0.25) continue;
      const w = 10 + r() * 16;
      const d = 10 + r() * 14;
      const h = 8 + r() * (r() < 0.2 ? 60 : 26);
      const lat = side * (clearance + d / 2 + 2 + r() * 10);
      track.point(s, lat, p);
      const rad = Math.hypot(w, d) / 2;
      // Skip if it would sit on the road anywhere along the loop, or overlap another building.
      let blocked = false;
      for (let i = 0; i < track.count && !blocked; i += 3) {
        if (Math.hypot(track.px[i] - p.x, track.pz[i] - p.z) < clearance + rad * 0.75) blocked = true;
      }
      for (const b of placed) if (!blocked && Math.hypot(b.x - p.x, b.z - p.z) < (b.rad + rad) * 0.8) blocked = true;
      if (blocked) continue;
      placed.push({ x: p.x, z: p.z, rad });
      const i = track.wrap(Math.round(s / track.ds));
      const yaw = Math.atan2(track.tx[i], track.tz[i]);
      const box = new BoxGeometry(w, h, d);
      // Scale UVs so windows keep a real size (one cell ≈ 3 m) on every face.
      const uv = box.getAttribute('uv') as BufferAttribute;
      const pos = box.getAttribute('position') as BufferAttribute;
      const nrm = box.getAttribute('normal') as BufferAttribute;
      for (let v = 0; v < uv.count; v++) {
        const nx = Math.abs(nrm.getX(v));
        const ny = Math.abs(nrm.getY(v));
        const along = nx > 0.5 ? pos.getZ(v) : pos.getX(v);
        if (ny > 0.5) uv.setXY(v, 0.01, 0.01);
        else uv.setXY(v, along / 24, (pos.getY(v) + h / 2) / 48);
      }
      box.rotateY(yaw).translate(p.x, h / 2 - 0.05, p.z);
      buckets[Math.floor(r() * variants.length)].push(box);
      if (r() < 0.22) {
        const sign = new BoxGeometry(w * 0.5, 1.4, 0.2)
          .translate(0, 0, (side > 0 ? -1 : 1) * (d / 2 + 0.15))
          .rotateY(yaw)
          .translate(p.x, 5 + r() * Math.min(10, h - 7), p.z);
        neon.push(sign);
      }
    }
  }
  variants.forEach((tex, k) => {
    if (!buckets[k].length) return;
    const mat = new MeshStandardMaterial({ color: '#1a1d24', roughness: 0.85, emissive: new Color('#ffffff'), emissiveMap: tex, emissiveIntensity: 1.4 });
    g.add(new Mesh(mergeGeometries(buckets[k]), mat));
  });
  if (neon.length) {
    const colors = ['#ff3d7f', '#36e1ff', '#ffb02e', '#8a5cff'];
    const groups: BufferGeometry[][] = colors.map(() => []);
    neon.forEach((n, k) => groups[k % colors.length].push(n));
    groups.forEach((list, k) => {
      if (!list.length) return;
      const c = new Color(colors[k]).multiplyScalar(3);
      g.add(new Mesh(mergeGeometries(list), new MeshBasicMaterial({ color: c })));
    });
  }
  return g;
}

/** The rest of the street network, drawn as plain asphalt beyond the barriers. */
function sideStreets(streets: [number, number][][], terrain: Terrain): Mesh {
  const pos: number[] = [];
  const half = 3.6;
  for (const line of streets) {
    for (let i = 1; i < line.length; i++) {
      const [x0, z0] = line[i - 1];
      const [x1, z1] = line[i];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 0.01) continue;
      // Extend each segment by half a width so joints overlap without gaps.
      const ux = (x1 - x0) / len;
      const uz = (z1 - z0) / len;
      const nx = -uz * half;
      const nz = ux * half;
      const ax = x0 - ux * half;
      const az = z0 - uz * half;
      const bx = x1 + ux * half;
      const bz = z1 + uz * half;
      const ya = terrain.heightAt(ax, az) + 0.06;
      const yb = terrain.heightAt(bx, bz) + 0.06;
      pos.push(ax + nx, ya, az + nz, bx + nx, yb, bz + nz, bx - nx, yb, bz - nz);
      pos.push(ax + nx, ya, az + nz, bx - nx, yb, bz - nz, ax - nx, ya, az - nz);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.computeVertexNormals();
  return new Mesh(g, new MeshStandardMaterial({ color: '#202126', roughness: 0.9, side: DoubleSide }));
}

/**
 * Real building footprints, extruded. Heights come from the map where it has
 * them; otherwise 2–5 floors, like most of the town.
 */
function footprints(list: Scenery['buildings'], terrain: Terrain): Group {
  const g = new Group();
  const r = rng(17);
  const variants = [windowTexture(1, true), windowTexture(2, false), windowTexture(3, true)];
  const walls: { pos: number[]; uv: number[] }[] = variants.map(() => ({ pos: [], uv: [] }));
  const roofs: BufferGeometry[] = [];
  for (const b of list) {
    const pts = b.p;
    if (pts.length < 3) continue;
    const h = b.h ?? (2 + Math.floor(r() * 4)) * 3.2 + 0.6;
    // Stand on the lowest corner, so hillside buildings never float.
    const base = Math.min(...pts.map(([x, z]) => terrain.heightAt(x, z))) - 0.3;
    const top = base + h + 0.3;
    const w = walls[Math.floor(r() * variants.length)];
    // Walls: one quad per edge. UVs in metres so windows keep a real size.
    let u = r() * 24;
    for (let i = 0; i < pts.length; i++) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[(i + 1) % pts.length];
      const len = Math.hypot(x1 - x0, z1 - z0);
      w.pos.push(x0, base, z0, x1, base, z1, x1, top, z1, x0, base, z0, x1, top, z1, x0, top, z0);
      const u0 = u / 24;
      const u1 = (u + len) / 24;
      const v1 = (top - base) / 48;
      w.uv.push(u0, 0, u1, 0, u1, v1, u0, 0, u1, v1, u0, v1);
      u += len;
    }
    // Roof: the footprint triangulated at the top.
    const shape = new Shape(pts.map(([x, z]) => new Vector2(x, -z)));
    const roof = new ShapeGeometry(shape);
    roof.rotateX(-Math.PI / 2);
    roof.translate(0, top, 0);
    roofs.push(roof);
  }
  variants.forEach((tex, k) => {
    const data = walls[k];
    if (!data.pos.length) return;
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(data.pos), 3));
    geo.setAttribute('uv', new BufferAttribute(new Float32Array(data.uv), 2));
    geo.computeVertexNormals();
    const mat = new MeshStandardMaterial({ color: '#23262d', roughness: 0.85, emissive: new Color('#ffffff'), emissiveMap: tex, emissiveIntensity: 1.3, side: DoubleSide });
    g.add(new Mesh(geo, mat));
  });
  if (roofs.length) g.add(new Mesh(mergeGeometries(roofs), new MeshStandardMaterial({ color: '#2b2c30', roughness: 0.95, side: DoubleSide })));
  return g;
}

function startLine(track: Track): Object3D {
  const g = new Group();
  const p = new Vector3();
  track.point(0, 0, p);
  const yaw = track.yawAt(0);
  const line = new Mesh(new PlaneGeometry(track.halfWidth * 2, 1.2).rotateX(-Math.PI / 2), new MeshStandardMaterial({ map: checkerTexture(), roughness: 0.8 }));
  line.position.set(p.x, p.y + 0.012, p.z);
  line.rotation.y = yaw;
  g.add(line);
  const frame = new Group();
  frame.position.copy(p).setY(track.baseHeight(0));
  frame.rotation.y = yaw;
  const steel = new MeshStandardMaterial({ color: '#30333a', metalness: 0.6, roughness: 0.4 });
  for (const sx of [-1, 1]) {
    const leg = new Mesh(new BoxGeometry(0.5, 6.4, 0.5), steel);
    leg.position.set(sx * (track.wallOffset + 0.4), 3.2, 0);
    frame.add(leg);
  }
  const beam = new Mesh(new BoxGeometry(track.wallOffset * 2 + 1.4, 1.3, 0.6), steel);
  beam.position.set(0, 6.4, 0);
  frame.add(beam);
  const signMat = new MeshBasicMaterial({ map: signTexture(`${track.name.toUpperCase()} · START / FINISH`, '#ffe2a8', '#101218', 1024, 96) });
  signMat.color.setScalar(1.6);
  for (const dz of [-0.31, 0.31]) {
    const sign = new Mesh(new PlaneGeometry(track.wallOffset * 2, 1.0), signMat);
    sign.position.set(0, 6.4, dz);
    if (dz < 0) sign.rotation.y = Math.PI;
    frame.add(sign);
  }
  g.add(frame);
  return g;
}
