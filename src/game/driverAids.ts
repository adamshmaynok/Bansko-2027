import { Vector3 } from 'three';
import { clamp, lerp } from '../physics/constants';
import type { Vehicle } from '../physics/vehicle';
import type { RawInput } from './input';

const _p = new Vector3();
const _v = new Vector3();

function approach(cur: number, target: number, up: number, down: number, dt: number): number {
  const rate = target > cur ? up : down;
  const d = target - cur;
  const step = rate * dt;
  return Math.abs(d) <= step ? target : cur + Math.sign(d) * step;
}

/**
 * Turns keys or pads into what a driver's hands and feet would do.
 * None of this changes the physics; it only shapes the inputs.
 *
 * Keyboard keys are on/off, so pedals ramp in over ~0.15 s and steering
 * moves at a finite rate, like a real steering wheel.
 *
 * "Steering help" mimics two things real drivers get from the steering:
 *  - Self-alignment (caster): with no input, the front wheels line up with
 *    the direction the front axle is actually travelling, which is what lets
 *    a car catch a slide when you relax your hands.
 *  - Feel for the limit: input asks for "this much past straight-ahead
 *    travel", capped near the front tyres' peak slip angle, so a full key
 *    press does not just scrub the fronts.
 * Switch it off (H) to steer the wheels directly by lock angle.
 */
export class DriverAids {
  steeringHelp = true;
  /** Traction control: trims throttle when the driven wheels spin, like a modern car's TCS. */
  tractionControl = true;
  private tcCut = 0;
  private steer = 0;
  private throttle = 0;
  private brake = 0;
  private handbrake = 0;
  /** Forces brakes on (race countdown). */
  hold = false;

  /** How much throttle traction control is taking away right now (0..1). */
  get tractionCut(): number {
    return this.tcCut;
  }

  reset(): void {
    this.steer = this.throttle = this.brake = this.handbrake = this.tcCut = 0;
  }

  apply(dt: number, raw: RawInput, v: Vehicle): void {
    const lock = v.params.steeringLock;

    // Pedals.
    if (raw.analog) {
      this.throttle = raw.throttle;
      this.brake = raw.brake;
    } else {
      this.throttle = approach(this.throttle, raw.throttle, 7, 12, dt);
      this.brake = approach(this.brake, raw.brake, 5, 12, dt);
    }
    this.handbrake = approach(this.handbrake, raw.handbrake, 14, 14, dt);

    // Automatic gearbox may swap the pedals in reverse.
    const pedals = v.drivetrain.automaticPedals(dt, v.forwardSpeed, this.throttle, this.brake);

    // Where is the front axle going, relative to where the nose points?
    const b = v.body;
    b.localToWorld(_p.set(0, 0, v.params.front.mountZ), _p);
    b.pointVelocity(_p, _v);
    b.worldDirToLocal(_v, _v);
    const fwd = -_v.z;
    const speed = Math.hypot(_v.x, _v.z);
    const travel = Math.atan2(-_v.x, Math.max(fwd, 0.5)); // positive = drifting to the left of the nose

    let target = raw.steer * lock;
    if (this.steeringHelp && fwd > 1) {
      const blend = clamp((speed - 3) / 6, 0, 1);
      const limit = v.params.front.tyre.peakSlipAngle * 1.25;
      const centre = clamp(travel, -lock, lock);
      const helped = clamp(centre + raw.steer * limit, -lock, lock);
      target = lerp(target, helped, blend);
    }
    this.steer = approach(this.steer, target, raw.analog ? 9 : 3.2, raw.analog ? 9 : 4.5, dt);

    // Traction control: if the driven tyres slip well past their peak, back the
    // throttle off quickly, then give it back gently.
    let throttle = pedals.throttle;
    if (this.tractionControl) {
      const w = v.wheels[0].driven ? [v.wheels[0], v.wheels[1]] : [v.wheels[2], v.wheels[3]];
      const slip = Math.max(w[0].slipRatio, w[1].slipRatio);
      // Aim a little past the tyre's peak slip, where it still drives hard.
      const limit = w[0].axle.tyre.peakSlipRatio * 1.8;
      const target = slip > limit ? clamp((slip - limit) / (2 * limit), 0, 0.6) : 0;
      // Cut quickly, give back quickly: a slow recovery bogs the engine.
      this.tcCut = target > this.tcCut ? this.tcCut + (target - this.tcCut) * Math.min(1, dt * 30) : Math.max(target, this.tcCut - 6 * dt);
      throttle *= 1 - this.tcCut;
    } else this.tcCut = 0;

    const c = v.controls;
    c.steer = this.steer;
    c.throttle = throttle;
    c.brake = this.hold ? 1 : pedals.brake;
    c.handbrake = this.hold ? 1 : this.handbrake;
  }
}
