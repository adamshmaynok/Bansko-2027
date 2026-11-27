import { CatmullRomCurve3, Vector3 } from 'three';
import type { Ground, GroundSample, WallHit } from '../physics/ground';

/**
 * A circuit is a closed centreline spline plus a few widths. The road is
 * described in (s, lateral) coordinates: s = metres along the centreline,
 * lateral = metres to the right of it. Height, grip and walls are all
 * functions of (s, lateral).
 */
export interface TrackDef {
  name: string;
  /** Centreline control points in metres (x = east, z = south). The first point is the start line. */
  points: ReadonlyArray<readonly [number, number]>;
  halfWidth?: number; // m of asphalt each side of the centreline
  kerbWidth?: number;
  wallOffset?: number; // m from the centreline to the barrier face
  /** Road height at each control point (m). Leave out for a flat circuit. */
  heights?: ReadonlyArray<number>;
  /** Beyond the kerb: a gravel run-off (race circuit) or a raised town pavement. */
  outside?: 'runoff' | 'pavement';
}

/**
 * "Harbour Loop": the original invented circuit through a port district.
 * About 1.3 km with a long straight, a hairpin, a fast sweeper and an S-bend.
 */
export const HARBOUR_LOOP: TrackDef = {
  name: 'Harbour Loop',
  points: [
    [0, 60], [0, -120], [6, -200], [40, -250], [100, -262], [165, -245],
    [205, -205], [210, -150], [182, -112], [160, -72], [178, -28], [238, -4],
    [292, 40], [306, 108], [272, 162], [200, 182], [128, 168], [70, 140], [24, 108],
  ],
};

export interface TrackLocation {
  index: number;
  s: number; // m along the centreline
  lateral: number; // m right of the centreline
}

export class Track implements Ground {
  readonly name: string;
  readonly halfWidth: number;
  readonly kerbWidth: number;
  readonly wallOffset: number;
  readonly outside: 'runoff' | 'pavement';
  readonly length: number;
  readonly count: number;
  readonly ds: number;
  /** Centreline samples: position, unit tangent, unit right normal. */
  readonly px: Float64Array;
  readonly pz: Float64Array;
  /** Road height of the centreline at each sample: the hills. */
  readonly py: Float64Array;
  readonly tx: Float64Array;
  readonly tz: Float64Array;
  private hint = 0;

  constructor(def: TrackDef = HARBOUR_LOOP) {
    this.name = def.name;
    this.halfWidth = def.halfWidth ?? 7;
    this.kerbWidth = def.kerbWidth ?? 0.9;
    this.wallOffset = def.wallOffset ?? 9.4;
    this.outside = def.outside ?? 'runoff';
    const curve = new CatmullRomCurve3(
      def.points.map(([x, z], i) => new Vector3(x, def.heights?.[i] ?? 0, z)),
      true,
      'centripetal',
    );
    this.length = curve.getLength();
    this.count = Math.round(this.length); // ~1 m spacing
    this.ds = this.length / this.count;
    this.px = new Float64Array(this.count);
    this.pz = new Float64Array(this.count);
    this.py = new Float64Array(this.count);
    this.tx = new Float64Array(this.count);
    this.tz = new Float64Array(this.count);
    const p = new Vector3();
    const t = new Vector3();
    for (let i = 0; i < this.count; i++) {
      const u = i / this.count;
      curve.getPointAt(u, p);
      curve.getTangentAt(u, t);
      this.px[i] = p.x;
      this.pz[i] = p.z;
      this.py[i] = p.y;
      const len = Math.hypot(t.x, t.z);
      this.tx[i] = t.x / len;
      this.tz[i] = t.z / len;
    }
  }

  /** Right-hand normal of sample i (forward × up). */
  rightX(i: number): number {
    return -this.tz[i];
  }
  rightZ(i: number): number {
    return this.tx[i];
  }

  wrap(i: number): number {
    return ((i % this.count) + this.count) % this.count;
  }

  /** World position on the track at (s, lateral). */
  point(s: number, lateral: number, out: Vector3): Vector3 {
    const f = (((s / this.ds) % this.count) + this.count) % this.count;
    const i = Math.floor(f);
    const j = this.wrap(i + 1);
    const k = f - i;
    const x = this.px[i] + (this.px[j] - this.px[i]) * k;
    const z = this.pz[i] + (this.pz[j] - this.pz[i]) * k;
    return out.set(x + this.rightX(i) * lateral, this.heightAt(s, lateral), z + this.rightZ(i) * lateral);
  }

  /** Heading angle (about +Y) for a car facing along the track at s. */
  yawAt(s: number): number {
    const i = this.wrap(Math.round(s / this.ds));
    return Math.atan2(-this.tx[i], -this.tz[i]);
  }

  private dist2(i: number, x: number, z: number): number {
    const dx = x - this.px[i];
    const dz = z - this.pz[i];
    return dx * dx + dz * dz;
  }

  /**
   * Nearest centreline sample. Walks downhill from the last answer, which is
   * nearly always within a step or two, and falls back to a full search.
   */
  locate(x: number, z: number, out: TrackLocation, hint = this.hint): TrackLocation {
    let i = this.wrap(hint);
    let d = this.dist2(i, x, z);
    for (let n = 0; n < 400; n++) {
      const a = this.wrap(i + 1);
      const b = this.wrap(i - 1);
      const da = this.dist2(a, x, z);
      const db = this.dist2(b, x, z);
      if (da < d && da <= db) {
        i = a;
        d = da;
      } else if (db < d) {
        i = b;
        d = db;
      } else break;
    }
    if (d > 40 * 40) {
      for (let k = 0; k < this.count; k++) {
        const dk = this.dist2(k, x, z);
        if (dk < d) {
          d = dk;
          i = k;
        }
      }
    }
    this.hint = i;
    const dx = x - this.px[i];
    const dz = z - this.pz[i];
    out.index = i;
    out.s = i * this.ds + dx * this.tx[i] + dz * this.tz[i];
    out.lateral = dx * this.rightX(i) + dz * this.rightZ(i);
    return out;
  }

  /** Centreline height at s: the hill profile, linearly interpolated between samples. */
  baseHeight(s: number): number {
    const f = (((s / this.ds) % this.count) + this.count) % this.count;
    const i = Math.floor(f);
    const k = f - i;
    return this.py[i] + (this.py[this.wrap(i + 1)] - this.py[i]) * k;
  }

  /**
   * Road surface: the hill profile plus gentle undulation on the asphalt,
   * ridged kerbs and a dip into the run-off. The road is level across its width.
   */
  heightAt(s: number, lateral: number): number {
    return this.baseHeight(s) + this.surfaceAt(s, lateral);
  }

  private surfaceAt(s: number, lateral: number): number {
    const a = Math.abs(lateral);
    if (a <= this.halfWidth) {
      return 0.012 * Math.sin(s * 0.23 + 1.3) * Math.cos(lateral * 0.35) + 0.006 * Math.sin(s * 0.9 + lateral * 0.5);
    }
    if (a <= this.halfWidth + this.kerbWidth) {
      const ridge = Math.sin((s / 1.2) * Math.PI) > 0 ? 0.012 : 0;
      return 0.03 + ridge;
    }
    // A town pavement is a 12 cm kerb step up; a circuit run-off dips slightly.
    return this.outside === 'pavement' ? 0.12 : -0.02;
  }

  gripAt(lateral: number): number {
    const a = Math.abs(lateral);
    if (a <= this.halfWidth) return 1;
    if (a <= this.halfWidth + this.kerbWidth) return 0.9;
    return this.outside === 'pavement' ? 0.85 : 0.6;
  }

  private readonly loc: TrackLocation = { index: 0, s: 0, lateral: 0 };

  sample(x: number, z: number, out: GroundSample): void {
    const e = 0.15;
    const L = this.locate(x, z, this.loc);
    const h = this.heightAt(L.s, L.lateral);
    // Slope from finite differences in s and lateral, turned into a world normal.
    const hs = (this.heightAt(L.s + e, L.lateral) - h) / e;
    const hl = (this.heightAt(L.s, L.lateral + e) - h) / e;
    const i = L.index;
    const gx = hs * this.tx[i] + hl * this.rightX(i);
    const gz = hs * this.tz[i] + hl * this.rightZ(i);
    out.height = h;
    out.normal.set(-gx, 1, -gz).normalize();
    out.grip = this.gripAt(L.lateral);
  }

  wallContact(x: number, z: number, out: WallHit): boolean {
    const L = this.locate(x, z, this.loc);
    const depth = Math.abs(L.lateral) - this.wallOffset;
    if (depth <= 0) return false;
    const sgn = L.lateral > 0 ? -1 : 1; // push back towards the centreline
    out.depth = depth;
    out.nx = this.rightX(L.index) * sgn;
    out.nz = this.rightZ(L.index) * sgn;
    return true;
  }

  /** Smallest corner radius on the centreline (for checking the layout). */
  minRadius(): number {
    let min = Infinity;
    for (let i = 0; i < this.count; i++) {
      const j = this.wrap(i + 3);
      const cross = this.tx[i] * this.tz[j] - this.tz[i] * this.tx[j];
      const ang = Math.asin(Math.max(-1, Math.min(1, cross)));
      if (Math.abs(ang) > 1e-6) min = Math.min(min, (3 * this.ds) / Math.abs(ang));
    }
    return min;
  }
}
