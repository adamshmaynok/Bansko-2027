import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { Track } from '../src/track/track';

describe('track layout', () => {
  const t = new Track();
  it('has drivable corners and no overlapping sections', () => {
    console.log('length', t.length.toFixed(0), 'm; min radius', t.minRadius().toFixed(1), 'm');
    expect(t.minRadius()).toBeGreaterThan(t.wallOffset + 4);
    // Any two samples more than 60 m apart along the track must be > 2 × wall offset apart in space.
    let closest = Infinity;
    for (let i = 0; i < t.count; i += 2) {
      for (let j = i + 60; j < t.count; j += 2) {
        if (t.count - (j - i) < 60) continue;
        closest = Math.min(closest, Math.hypot(t.px[i] - t.px[j], t.pz[i] - t.pz[j]));
      }
    }
    console.log('closest separate sections', closest.toFixed(1), 'm');
    expect(closest).toBeGreaterThan(2 * t.wallOffset + 4);
  });

  it('locates points by s and lateral', () => {
    const p = t.point(500, 3, new Vector3());
    const loc = t.locate(p.x, p.z, { index: 0, s: 0, lateral: 0 });
    expect(loc.s).toBeCloseTo(500, 0);
    expect(loc.lateral).toBeCloseTo(3, 1);
  });
});
