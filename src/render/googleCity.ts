import { Group, Matrix4, Mesh, Raycaster, Vector3, type Camera, type WebGLRenderer } from 'three';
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
const GEOID_OFFSET = 19.3; // m, EGM96 geoid above the WGS84 ellipsoid here (approx.)
const LOGO = 'https://maps.gstatic.com/mapfiles/api-3/images/google_white5.png';

export class GoogleCity {
  /** Rotated into our axes (+X east, +Z south); holds Google's tile group. */
  readonly root = new Group();
  readonly tiles: TilesRenderer;
  private flatten: TileFlatteningPlugin;
  private calibrated = false;
  private failed = false;
  private settled = false; // a batch of tiles has finished loading
  private readonly raycaster = new Raycaster();

  constructor(
    apiKey: string,
    private readonly track: Track,
    datum: number,
    private readonly roadShape: Mesh,
  ) {
    const tiles = new TilesRenderer();
    tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken: apiKey, autoRefreshToken: true, logoUrl: LOGO }));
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
    tiles.errorTarget = 8; // lower = sharper (more data); 8 is crisp at street level
    tiles.addEventListener('load-error', () => {
      this.failed = true;
    });
    tiles.addEventListener('tiles-load-end', () => {
      this.settled = true;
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
    if (!this.calibrated && this.settled) this.calibrate(carPosition);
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
      // Use the first hit that is plausibly the street: our start height is
      // already right to within metres, so anything far off is a coarse,
      // low-detail tile that has not been refined yet.
      for (const hit of this.raycaster.intersectObject(this.tiles.group, true)) {
        const d = hit.point.y - this.track.baseHeight(s);
        if (Math.abs(d) < 40) {
          deltas.push(d);
          break;
        }
      }
    }
    if (deltas.length < 7) {
      this.settled = false; // not enough of the street loaded yet; try after the next batch
      return;
    }
    deltas.sort((a, b) => a - b);
    const median = deltas[Math.floor(deltas.length / 2)];
    // Google's street sits 6 cm under ours, so our painted road always wins.
    this.root.position.y -= median + 0.06;
    this.root.updateMatrixWorld();
    this.calibrated = true;
    this.addRoadFlattening();
    console.info(`[google 3D] street height matched: shifted ${(-median).toFixed(2)} m (${deltas.length} samples)`);
  }

  /** Flatten Google's mesh under our road: the shape must be in the tileset's own frame. */
  private addRoadFlattening(): void {
    const toLocal = new Matrix4().copy(this.tiles.group.matrixWorld).invert();
    const shape = new Mesh(this.roadShape.geometry.clone().applyMatrix4(toLocal));
    const down = new Vector3(0, -1, 0).transformDirection(toLocal);
    this.flatten.addShape(shape, down, 10); // flatten anything within 10 m of the road surface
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
