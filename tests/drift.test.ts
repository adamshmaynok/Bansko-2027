import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { DriverAids } from '../src/game/driverAids';
import { DT } from '../src/physics/constants';
import { FlatGround } from '../src/physics/ground';
import { Vehicle } from '../src/physics/vehicle';
import { deriveSetup } from '../src/tuning/derive';
import { PRESETS } from '../src/tuning/tune';

/** Body slip angle β: angle between where the car points and where it goes. */
function beta(v: Vehicle): number {
  const l = v.body.worldDirToLocal(v.body.velocity, new Vector3());
  return (Math.atan2(-l.x, -l.z) * 180) / Math.PI;
}

describe('drifting', () => {
  it('the drift setup holds a steady slide on balanced throttle after a handbrake flick', () => {
    const tune = PRESETS.find((p) => p.id === 'drift')!.tune;
    const v = new Vehicle(deriveSetup(tune).params);
    v.reset(0, 0, 0, 0);
    const g = new FlatGround();
    const aids = new DriverAids();
    aids.tractionControl = false; // drifters switch it off
    let t = 0;
    let maxBeta = 0;
    let sustained = 0;
    for (let i = 0; i < 14 / DT; i++) {
      const raw = { steer: 0, throttle: 0, brake: 0, handbrake: 0, analog: false };
      if (t < 5) raw.throttle = v.forwardSpeed < 16 ? 1 : 0; // ~60 km/h in 2nd
      else if (t < 5.6) { raw.steer = 1; raw.handbrake = t < 5.35 ? 1 : 0; raw.throttle = t > 5.35 ? 1 : 0; }
      else { raw.throttle = 0.5; raw.steer = 0.3; } // hold it on part throttle, steering help self-aligns
      aids.apply(DT, raw, v);
      v.step(DT, g);
      t += DT;
      const b = Math.abs(beta(v));
      if (t > 5.6 && v.speed > 5) {
        maxBeta = Math.max(maxBeta, b);
        if (b > 12 && b < 60) sustained += DT;
      }
    }
    const up = v.body.localDirToWorld(new Vector3(0, 1, 0), new Vector3()).y;
    console.log(`max body slip ${maxBeta.toFixed(0)}°, ${sustained.toFixed(1)} s drifting at 12–60°, upright ${up.toFixed(2)}`);
    expect(sustained).toBeGreaterThan(3);
    expect(maxBeta).toBeLessThan(60);
    expect(up).toBeGreaterThan(0.9);
  });
});
