import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { DriverAids } from '../src/game/driverAids';
import { LapTimer } from '../src/game/race';
import { DT } from '../src/physics/constants';
import { Vehicle } from '../src/physics/vehicle';
import { MAALOT } from '../src/track/maalotTrack';
import { Track, type TrackLocation } from '../src/track/track';
import { analyse } from '../src/tuning/analysis';
import { deriveSetup } from '../src/tuning/derive';
import { PRESETS, type Tune } from '../src/tuning/tune';

const track = new Track(MAALOT);

/** A simple robot driver: pure-pursuit steering and a speed limit from the curvature ahead. */
function lap(tune: Tune, seconds = 260): { best: number | null; walls: number; laps: number; resets: number } {
  const v = new Vehicle(deriveSetup(tune).params);
  const start = track.length - 30;
  const p = track.point(start, 0, new Vector3());
  v.reset(p.x, p.y, p.z, track.yawAt(start));
  const aids = new DriverAids();
  aids.steeringHelp = false;
  const timer = new LapTimer(track);
  timer.start('practice', start, 'test');
  const loc: TrackLocation = { index: 0, s: 0, lateral: 0 };
  const target = new Vector3();
  const local = new Vector3();
  let walls = 0;
  let resets = 0;
  let stuck = 0;
  // The robot knows the car: it corners at 75 % of the garage estimate.
  const latG = analyse(tune).maxLatG * 0.75;
  for (let i = 0; i < seconds / DT; i++) {
    const b = v.body.position;
    track.locate(b.x, b.z, loc);
    const speed = v.forwardSpeed;
    const look = 6 + Math.max(0, speed) * 0.35;
    track.point(loc.s + look, 0, target);
    v.body.worldDirToLocal(local.subVectors(target, b), local);
    const angle = Math.atan2(-local.x, -local.z);
    // Curvature over the next stretch sets a safe speed (v² = μ g r).
    let maxTurn = 0;
    for (let d = 5; d < 30 + Math.max(0, speed) * 2.4; d += 4) {
      const i0 = track.wrap(Math.round((loc.s + d) / track.ds));
      const i1 = track.wrap(i0 + 6);
      const cross = Math.abs(track.tx[i0] * track.tz[i1] - track.tz[i0] * track.tx[i1]);
      maxTurn = Math.max(maxTurn, cross / (6 * track.ds));
    }
    const vMax = Math.sqrt((latG * 9.81) / Math.max(maxTurn, 1e-4));
    const raw = {
      steer: Math.max(-1, Math.min(1, (angle * 2.2) / v.params.steeringLock)),
      throttle: speed < vMax ? 1 : 0,
      brake: speed > vMax + 2 ? 0.7 : 0,
      handbrake: 0,
      analog: true,
    };
    aids.apply(DT, raw, v);
    v.step(DT, track);
    if (v.wallImpact > 0.5) walls++;
    timer.update(DT, track.locate(v.body.position.x, v.body.position.z, loc).s, v.body.position, v.body.orientation);
    if (!Number.isFinite(v.body.position.x)) throw new Error('NaN');
    // Like a player pressing R: if wedged for 3 s, put the car back on the road.
    stuck = Math.abs(v.forwardSpeed) < 1 ? stuck + DT : 0;
    if (stuck > 3) {
      const back = track.point(loc.s, 0, new Vector3());
      v.reset(back.x, back.y, back.z, track.yawAt(loc.s));
      resets++;
      stuck = 0;
    }
  }
  return { best: timer.bestLap, walls, laps: timer.laps.length, resets };
}

describe("a robot driver laps Ma'alot-Tarshiha", () => {
  it('completes laps with every preset', () => {
    for (const p of PRESETS) {
      const r = lap(p.tune);
      console.log(`${p.label.padEnd(12)} best ${r.best?.toFixed(2)} s, laps ${r.laps}, wall contacts ${r.walls}, resets ${r.resets}`);
      expect(r.laps).toBeGreaterThanOrEqual(1);
      expect(r.best).not.toBeNull();
      expect(r.resets).toBeLessThanOrEqual(2);
    }
  });
});
