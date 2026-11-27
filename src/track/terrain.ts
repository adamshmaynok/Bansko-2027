import type { Track, TrackLocation } from './track';

/** Real elevation around the circuit: a regular grid in local metres (row 0 = smallest z). */
export interface TerrainGrid {
  x0: number;
  z0: number;
  step: number;
  nx: number;
  nz: number;
  h: number[];
}

/**
 * Ground height for scenery (hills, side streets, building bases).
 *
 * The raw elevation grid is 30 m and a little noisy, while the road follows
 * its own smoothed profile. Near the circuit the ground is blended to sit
 * just under the road, so nothing floats above it or buries it; further out
 * it is the real terrain. The car never touches this: it drives on the track.
 */
export class Terrain {
  private readonly loc: TrackLocation = { index: 0, s: 0, lateral: 0 };

  constructor(
    readonly grid: TerrainGrid,
    private readonly track: Track,
  ) {}

  /** Raw elevation, bilinear, clamped at the grid edges. */
  raw(x: number, z: number): number {
    const g = this.grid;
    const fi = Math.min(Math.max((x - g.x0) / g.step, 0), g.nx - 1.001);
    const fj = Math.min(Math.max((z - g.z0) / g.step, 0), g.nz - 1.001);
    const i = Math.floor(fi);
    const j = Math.floor(fj);
    const u = fi - i;
    const v = fj - j;
    const H = (a: number, b: number): number => g.h[b * g.nx + a];
    const top = H(i, j) * (1 - u) + H(i + 1, j) * u;
    const bottom = H(i, j + 1) * (1 - u) + H(i + 1, j + 1) * u;
    return top * (1 - v) + bottom * v;
  }

  heightAt(x: number, z: number): number {
    const t = this.track;
    const L = t.locate(x, z, this.loc);
    const dist = Math.hypot(x - t.px[L.index], z - t.pz[L.index]);
    const road = t.baseHeight(L.s) - 0.3;
    const k = Math.min(1, Math.max(0, (dist - t.wallOffset - 2) / 35));
    const w = k * k * (3 - 2 * k);
    return road + (this.raw(x, z) - road) * w;
  }

  get bounds(): { x0: number; z0: number; x1: number; z1: number } {
    const g = this.grid;
    return { x0: g.x0, z0: g.z0, x1: g.x0 + (g.nx - 1) * g.step, z1: g.z0 + (g.nz - 1) * g.step };
  }
}
