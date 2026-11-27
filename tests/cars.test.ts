import { describe, expect, it } from 'vitest';
import { DriverAids } from '../src/game/driverAids';
import { DT, GRAVITY } from '../src/physics/constants';
import { FlatGround } from '../src/physics/ground';
import { Vehicle } from '../src/physics/vehicle';
import { analyse } from '../src/tuning/analysis';
import { CAR_ORDER, CARS, type CarId } from '../src/tuning/carSpec';
import { deriveSetup } from '../src/tuning/derive';
import { stockTune } from '../src/tuning/tune';

/** Published 0–100 km/h figures for the real cars each model is based on (s). */
const REFERENCE: Record<CarId, [number, number]> = {
  octavia: [6.1, 7.6], // 2020 Octavia RS 245: ~6.7 s
  liftback: [7.6, 9.2], // ~8.2 s
  hothatch: [5.9, 7.2], // ~6.4 s
  v6coupe: [5.3, 6.6], // ~5.8 s
  kr20: [5.5, 7.5],
};

function zeroToHundred(id: CarId): { t: number; vmax: number } {
  const v = new Vehicle(deriveSetup(stockTune(id)).params);
  v.reset(0, 0, 0, 0);
  const aids = new DriverAids();
  const g = new FlatGround();
  let t = 0;
  let t100 = -1;
  for (let i = 0; i < 40 / DT; i++) {
    aids.apply(DT, { steer: 0, throttle: t > 0.5 ? 1 : 0, brake: 0, handbrake: 0, analog: false }, v);
    v.step(DT, g);
    t += DT;
    if (t100 < 0 && v.forwardSpeed > 100 / 3.6) t100 = t - 0.5;
  }
  return { t: t100, vmax: v.forwardSpeed * 3.6 };
}

describe('the cars match their real-world performance', () => {
  for (const id of CAR_ORDER) {
    it(`${CARS[id].name}`, () => {
      const r = zeroToHundred(id);
      const v = new Vehicle(deriveSetup(stockTune(id)).params);
      v.reset(0, 0, 0, 0);
      for (let i = 0; i < 2 / DT; i++) v.step(DT, new FlatGround());
      const front = (v.wheels[0].load + v.wheels[1].load) / (v.params.mass * GRAVITY);
      console.log(`${CARS[id].name.padEnd(22)} ${CARS[id].drive}-drive  0–100 ${r.t.toFixed(2)} s  speed after 40 s ${r.vmax.toFixed(0)} km/h  front weight ${(front * 100).toFixed(0)} %  grip ${analyse(stockTune(id)).maxLatG.toFixed(2)} g`);
      expect(r.t).toBeGreaterThan(REFERENCE[id][0]);
      expect(r.t).toBeLessThan(REFERENCE[id][1]);
      expect(front).toBeCloseTo(CARS[id].frontWeight, 1);
    });
  }
});
