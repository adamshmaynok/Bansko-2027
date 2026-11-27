import { describe, expect, it } from 'vitest';
import { DEG, DT, GRAVITY } from '../src/physics/constants';
import { FlatGround } from '../src/physics/ground';
import { Vehicle } from '../src/physics/vehicle';
import { analyse } from '../src/tuning/analysis';
import { deriveSetup } from '../src/tuning/derive';
import { PRESETS, STOCK, type Tune } from '../src/tuning/tune';

const ground = new FlatGround();

function makeCar(tune: Tune = STOCK): Vehicle {
  const v = new Vehicle(deriveSetup(tune).params);
  v.reset(0, 0, 0, 0);
  return v;
}

function run(v: Vehicle, seconds: number, each?: (v: Vehicle) => void): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    each?.(v);
    // The automatic gearbox lives in the driver layer in the game; mimic it here.
    const c = v.controls;
    const pedals = v.drivetrain.automaticPedals(DT, v.forwardSpeed, c.throttle, c.brake);
    const saved = { throttle: c.throttle, brake: c.brake };
    c.throttle = pedals.throttle;
    c.brake = pedals.brake;
    v.step(DT, ground);
    c.throttle = saved.throttle;
    c.brake = saved.brake;
  }
}

describe('vehicle at rest', () => {
  it('settles on its springs and stays put', () => {
    const v = makeCar();
    run(v, 3);
    expect(v.speed).toBeLessThan(0.05);
    const total = v.wheels.reduce((s, w) => s + w.load, 0);
    expect(total).toBeGreaterThan(v.params.mass * GRAVITY * 0.97);
    expect(total).toBeLessThan(v.params.mass * GRAVITY * 1.03);
    const front = v.wheels[0].load + v.wheels[1].load;
    expect(front / total).toBeCloseTo(0.52, 1);
    expect(v.body.position.y).toBeCloseTo(v.restHeight, 1);
  });
});

describe('straight line', () => {
  it('accelerates 0–100 km/h in a plausible time', () => {
    const v = makeCar();
    run(v, 0.5);
    let t100 = -1;
    let t = 0;
    run(v, 20, (car) => {
      car.controls.throttle = 1;
      t += DT;
      if (t100 < 0 && car.forwardSpeed > 100 / 3.6) t100 = t;
    });
    console.log('0-100 km/h', t100.toFixed(2), 's; speed after 20 s', (v.forwardSpeed * 3.6).toFixed(0), 'km/h');
    expect(t100).toBeGreaterThan(4);
    expect(t100).toBeLessThan(9);
    expect(v.forwardSpeed * 3.6).toBeGreaterThan(180);
  });

  it('brakes from 100 km/h in a plausible distance', () => {
    const v = makeCar();
    run(v, 0.5);
    run(v, 30, (car) => {
      car.controls.throttle = car.forwardSpeed < 100 / 3.6 ? 1 : 0;
    });
    // now near 100 km/h
    const z0 = v.body.position.z;
    const v0 = v.forwardSpeed;
    let stopped = false;
    for (let i = 0; i < 8 / DT && !stopped; i++) {
      v.controls.throttle = 0;
      v.controls.brake = 0.75; // just under lock-up
      v.step(DT, ground);
      stopped = v.forwardSpeed < 0.1;
    }
    const dist = Math.abs(v.body.position.z - z0);
    const scaled = dist * Math.pow(100 / 3.6 / v0, 2);
    console.log('100-0 km/h', scaled.toFixed(1), 'm');
    expect(stopped).toBe(true);
    expect(scaled).toBeGreaterThan(30);
    expect(scaled).toBeLessThan(60);
  });
});

describe('cornering', () => {
  it('holds a steady circle at around 0.9 g', () => {
    const v = makeCar();
    run(v, 0.5);
    let maxLat = 0;
    // Speed controller on a fixed steer: creep up until it runs wide.
    run(v, 30, (car) => {
      car.controls.steer = 4 * DEG;
      const target = Math.min(5 + car.time * 1.2, 40);
      car.controls.throttle = car.forwardSpeed < target ? 0.5 : 0;
      maxLat = Math.max(maxLat, Math.abs(car.accelLocal.x) / GRAVITY);
    });
    console.log('steady circle max lateral', maxLat.toFixed(2), 'g');
    expect(maxLat).toBeGreaterThan(0.75);
    expect(maxLat).toBeLessThan(1.3);
  });

  it('is deterministic', () => {
    const a = makeCar();
    const b = makeCar();
    const drive = (car: Vehicle): void => {
      car.controls.throttle = 1;
      car.controls.steer = Math.sin(car.time) * 0.2;
    };
    run(a, 5, drive);
    run(b, 5, drive);
    expect(a.body.position.toArray()).toEqual(b.body.position.toArray());
  });
});

describe('tuning analysis', () => {
  it('ranks setups the way a tuner would expect', () => {
    const r = Object.fromEntries(PRESETS.map((p) => [p.id, analyse(p.tune)]));
    for (const [k, x] of Object.entries(r)) console.log(k, x.maxLatG.toFixed(2), 'g', x.limitedBy, 'bump', (x.setup.front.bumpTravel * 1000).toFixed(0), 'mm');
    expect(r.grip.maxLatG).toBeGreaterThan(r.stock.maxLatG);
    expect(r.show.maxLatG).toBeLessThan(r.stock.maxLatG);
    expect(r.stock.limitedBy).toBe('front');
    expect(r.show.setup.front.bumpTravel).toBeLessThan(0.03);
  });
});
