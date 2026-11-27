import { DataTexture, DoubleSide, FloatType, Group, Matrix4, Mesh, MeshBasicMaterial, NearestFilter, RedFormat, Raycaster, Vector2, Vector3, type Camera, type Material, type Object3D, type WebGLRenderer } from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { TilesRenderer } from '3d-tiles-renderer';
import { GLTFExtensionsPlugin, GoogleCloudAuthPlugin, ReorientationPlugin, TileCompressionPlugin, TileFlatteningPlugin } from '3d-tiles-renderer/plugins';
import type { Track } from '../track/track';

/**
 * Google Photorealistic 3D Tiles: the real, photographed city, streamed live.
 *
 * - The tiles are re-centred on our local origin (33.0175 N, 35.27 E) so the
 *   game's coordinates and Google's line up.
 * - Our road stays the drivable surface. Google's mesh is flattened under it,
 *   so parked cars and trees in the photographs never poke through.
 * - Heights: our road comes from SRTM (above the geoid); Google's mesh is
 *   above the WGS84 ellipsoid. We start from the geoid offset for northern
 *   Israel (~19 m) and then measure the difference on the real street.
 *
 * Requires a Google Maps Platform key with the Map Tiles API enabled
 * (VITE_GOOGLE_MAPS_KEY). Google's terms: show their logo and the data
 * credits, stream only (no caching or offline copies).
 */
const DEG = Math.PI / 180;
const LAT0 = 33.0175;
const LON0 = 35.27;
// m: ellipsoid height of our SRTM-based road. The EGM96 geoid is ~19 m above the
// ellipsoid here, but Google's streets measured 1.5–4 m lower than SRTM suggests.
const GEOID_OFFSET = 16.5;
const LOGO = 'https://maps.gstatic.com/mapfiles/api-3/images/google_white5.png';

export class GoogleCity {
  /** Rotated into our axes (+X east, +Z south); holds Google's tile group. */
  readonly root = new Group();
  readonly tiles: TilesRenderer;
  private flatten: TileFlatteningPlugin;
  private failed = false;
  /** Height matching: runs every half second until a few passes agree. */
  private calibrations = 0;
  private stablePasses = 0;
  private nextCalibration = 0;
  private started = 0;
  private readonly corridor: CorridorMap;
  private shape: Mesh | null = null;
  private readonly raycaster = new Raycaster();

  constructor(
    apiKey: string,
    private readonly track: Track,
    datum: number,
    private readonly roadShape: Mesh,
  ) {
    const tiles = new TilesRenderer();
    // useRecommendedSettings would force a coarse detail level (errorTarget 20); we want street-level detail.
    tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken: apiKey, autoRefreshToken: true, logoUrl: LOGO, useRecommendedSettings: false }));
    const draco = new DRACOLoader().setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
    tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: draco }));
    tiles.registerPlugin(new TileCompressionPlugin());
    // Put (LAT0, LON0) at the origin, Y up. Its frame is +Z north, +X west…
    tiles.registerPlugin(new ReorientationPlugin({ lat: LAT0 * DEG, lon: LON0 * DEG, height: datum + GEOID_OFFSET, recenter: true }));
    this.flatten = new TileFlatteningPlugin();
    tiles.registerPlugin(this.flatten);
    // …so turn it half a circle to match ours (+Z south, +X east).
    this.root.rotation.y = Math.PI;
    this.root.add(tiles.group);
    tiles.errorTarget = 6; // screen-space error in pixels: lower = sharper near the car (more data)
    tiles.addEventListener('load-error', () => {
      this.failed = true;
    });
    // Hide every part of Google's mesh that sits inside our road corridor and above
    // our road surface (hillside slabs, walls, parked cars on the racing line).
    this.corridor = corridorHeightMap(track);
    tiles.addEventListener('load-model', (e: { scene: Object3D }) => {
      e.scene.traverse((o) => {
        const m = o as Mesh;
        if (m.isMesh) this.clipToCorridor(m.material as Material);
      });
    });
    this.tiles = tiles;
  }

  /** True once Google answered with tiles (a bad key or no billing gives errors instead). */
  get working(): boolean {
    return !this.failed;
  }

  update(camera: Camera, renderer: WebGLRenderer, carPosition: Vector3): void {
    const t = this.tiles;
    t.setCamera(camera);
    t.setResolutionFromRenderer(camera, renderer);
    camera.updateMatrixWorld();
    this.root.updateMatrixWorld();
    t.update();
    // Match heights once the street around the car is loaded at full detail
    // (coarse tiles give wrong heights), or after 30 s with whatever is there.
    const now = performance.now();
    if (this.started === 0) this.started = now;
    const ready = t.loadProgress >= 0.999 || now - this.started > 30000;
    if (this.stablePasses < 3 && ready && now > this.nextCalibration) {
      this.nextCalibration = now + 500;
      this.calibrate(carPosition);
    }
  }

  get calibrated(): boolean {
    return this.calibrations > 0;
  }

  /**
   * Measure how high Google's street is compared with ours (straight down at
   * points on the road around the car), then shift the city so the two meet.
   */
  private calibrate(near: Vector3): void {
    const L = this.track.locate(near.x, near.z, { index: 0, s: 0, lateral: 0 });
    const deltas: number[] = [];
    const p = new Vector3();
    for (let k = -6; k <= 6; k++) {
      const s = L.s + k * 12;
      this.track.point(s, 0, p);
      this.raycaster.set(new Vector3(p.x, p.y + 80, p.z), new Vector3(0, -1, 0));
      // Use the first hit that is plausibly the street: the starting height is
      // right to within ~3 m, so anything further off is a coarse, low-detail
      // tile (or a roof or bridge), not the road surface.
      for (const hit of this.raycaster.intersectObject(this.tiles.group, true)) {
        const d = hit.point.y - this.track.baseHeight(s);
        if (Math.abs(d) < 8) {
          deltas.push(d);
          break;
        }
      }
    }
    if (deltas.length < 7) return; // not enough of the street loaded yet
    deltas.sort((a, b) => a - b);
    const median = deltas[Math.floor(deltas.length / 2)];
    // Once flattened, the street reads back as our corridor (−0.15 m); that means done.
    const settledValue = this.shape ? -0.15 : 0;
    const error = median - settledValue;
    if (Math.abs(error) < 0.1) {
      this.stablePasses++;
      if (!this.shape) this.updateFlattening();
      return;
    }
    this.stablePasses = 0;
    if (this.shape) return; // the corridor is flattened already; residual is off-road terrain
    this.root.position.y -= error;
    this.root.updateMatrixWorld();
    this.calibrations++;
    this.updateFlattening();
    console.info(`[google 3D] street height matched: shifted ${(-error).toFixed(2)} m (${deltas.length} samples)`);
  }

  /**
   * Flatten Google's mesh under our road corridor. The shape must be in the
   * tileset's own frame, so it is rebuilt whenever the city is moved.
   */
  private updateFlattening(): void {
    this.tiles.group.updateMatrixWorld(true);
    const toLocal = new Matrix4().copy(this.tiles.group.matrixWorld).invert();
    const geometry = this.roadShape.geometry.clone().applyMatrix4(toLocal);
    if (this.shape) {
      this.shape.geometry.dispose();
      this.shape.geometry = geometry;
      this.flatten.updateShape(this.shape);
      return;
    }
    // Double-sided: the plugin casts its rays from below the tile vertices, and a
    // one-sided shape can only be hit from above (that silently flattened nothing).
    this.shape = new Mesh(geometry, new MeshBasicMaterial({ side: DoubleSide }));
    const down = new Vector3(0, -1, 0).transformDirection(toLocal);
    // Infinity: everything above or below the corridor is pressed onto it. A finite
    // threshold leaves tall hillside half-flattened, which stretches into walls.
    this.flatten.addShape(this.shape, down, Infinity);
  }

  /** Inject the corridor test into a tile material's fragment shader. */
  private clipToCorridor(mat: Material): void {
    const c = this.corridor;
    mat.side = DoubleSide; // where a hill is cut, show its inside instead of a hole
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uCorridor = { value: c.texture };
      shader.uniforms.uCorridorOrigin = { value: c.origin };
      shader.uniforms.uCorridorSize = { value: c.size };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vCorridorWorld;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCorridorWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vCorridorWorld;\nuniform sampler2D uCorridor;\nuniform vec2 uCorridorOrigin;\nuniform vec2 uCorridorSize;',
        )
        .replace(
          'void main() {',
          `void main() {
  vec2 cuv = (vCorridorWorld.xz - uCorridorOrigin) / uCorridorSize;
  if (cuv.x > 0.0 && cuv.x < 1.0 && cuv.y > 0.0 && cuv.y < 1.0) {
    float roadY = texture2D(uCorridor, cuv).r;
    if (roadY > -9000.0 && vCorridorWorld.y > roadY + 0.05) discard;
  }`,
        );
    };
    mat.customProgramCacheKey = () => 'corridor-clip';
    mat.needsUpdate = true;
  }

  /** Google's required credits: their logo plus the data providers for what is on screen. */
  attributions(): { text: string; logo: string | null } {
    const list = this.tiles.getAttributions();
    let logo: string | null = null;
    const text: string[] = [];
    for (const a of list) {
      if (a.type === 'image') logo = String(a.value);
      else if (a.type === 'string') text.push(String(a.value));
    }
    return { text: text.join('; '), logo };
  }

  dispose(): void {
    this.tiles.dispose();
  }
}

/** The key, if one is configured (local .env.local or the GitHub Pages build secret). */
export function googleKey(): string | null {
  const k = (import.meta.env.VITE_GOOGLE_MAPS_KEY as string | undefined)?.trim();
  return k ? k : null;
}

interface CorridorMap {
  texture: DataTexture;
  origin: Vector2;
  size: Vector2;
}

/**
 * Top-down map of the road corridor (road, kerbs, pavement, railings): each
 * 0.5 m cell inside it holds the road height there; cells outside hold −10000.
 */
function corridorHeightMap(track: Track): CorridorMap {
  const half = track.wallOffset + 3;
  const cell = 0.5;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < track.count; i++) {
    x0 = Math.min(x0, track.px[i]);
    x1 = Math.max(x1, track.px[i]);
    z0 = Math.min(z0, track.pz[i]);
    z1 = Math.max(z1, track.pz[i]);
  }
  x0 -= half + 2;
  z0 -= half + 2;
  x1 += half + 2;
  z1 += half + 2;
  const w = Math.ceil((x1 - x0) / cell);
  const h = Math.ceil((z1 - z0) / cell);
  const data = new Float32Array(w * h).fill(-10000);
  const p = new Vector3();
  for (let s = 0; s < track.length; s += cell * 0.8) {
    const y = track.baseHeight(s);
    for (let lat = -half; lat <= half; lat += cell * 0.8) {
      track.point(s, lat, p);
      const i = Math.floor((p.x - x0) / cell);
      const j = Math.floor((p.z - z0) / cell);
      if (i >= 0 && j >= 0 && i < w && j < h) data[j * w + i] = y;
    }
  }
  const texture = new DataTexture(data, w, h, RedFormat, FloatType);
  texture.magFilter = texture.minFilter = NearestFilter;
  texture.flipY = false;
  texture.needsUpdate = true;
  return { texture, origin: new Vector2(x0, z0), size: new Vector2(w * cell, h * cell) };
}
