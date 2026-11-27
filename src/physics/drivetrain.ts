import { clamp, RAD_TO_RPM } from './constants';

/**
 * Drivetrain: engine → clutch → gearbox → differential → rear wheels.
 *
 * Every coupling (clutch, limited-slip differential, brakes) is solved the
 * same way, as an impulse that tries to make two spinning things match speed
 * within this step, clamped by how much torque the coupling can carry:
 *
 *     J_needed = (ω_a − ω_b) / (1/I_a + 1/I_b)      (angular impulse, N·m·s)
 *     J        = clamp(J_needed, ±capacity · dt)
 *
 * A clutch below its capacity behaves rigidly; above it, it slips. This is
 * stable at any stiffness, which a spring-like model would not be.
 */

export interface EngineParams {
  /** [rpm, N·m at full throttle] points, linearly interpolated. */
  torqueCurve: ReadonlyArray<readonly [number, number]>;
  idleRpm: number;
  redlineRpm: number;
  limiterRpm: number;
  inertia: number; // kg·m², crank + flywheel
  frictionTorque: number; // N·m, constant part of engine braking
  frictionPerRpm: number; // N·m per rpm
}

export interface GearboxParams {
  ratios: readonly number[]; // 1st .. top
  reverse: number;
  finalDrive: number;
  shiftTime: number; // s, clutch out and throttle cut
  upshiftRpm: number;
  downshiftRpm: number;
  clutchCapacity: number; // N·m
  efficiency: number; // share of engine torque that reaches the wheels (gear and diff losses)
}

export type DiffType = 'open' | 'lsd' | 'welded';

export interface DiffParams {
  type: DiffType;
  /** Locking torque available with no drive torque (N·m). */
  preload: number;
  /** Extra locking torque per N·m of drive torque, on power (0..1). */
  powerLock: number;
  /** Same, when the engine is braking the car (0..1). "1.5-way" = coast < power. */
  coastLock: number;
}

/** What the drivetrain needs from a wheel. */
export interface SpinningWheel {
  omega: number; // rad/s
  inertia: number; // kg·m²
  tyreTorque: number; // N·m from the road on the wheel this step
  brakeTorque: number; // N·m max this step (driver brake + handbrake)
  driven: boolean;
}

export function torqueAt(engine: EngineParams, rpm: number): number {
  const c = engine.torqueCurve;
  if (rpm <= c[0][0]) return c[0][1];
  for (let i = 1; i < c.length; i++) {
    if (rpm <= c[i][0]) {
      const [r0, t0] = c[i - 1];
      const [r1, t1] = c[i];
      return t0 + ((t1 - t0) * (rpm - r0)) / (r1 - r0);
    }
  }
  return c[c.length - 1][1];
}

export class Drivetrain {
  engine: EngineParams;
  gearbox: GearboxParams;
  diff: DiffParams;

  engineOmega: number;
  /** −1 reverse, 0 neutral, 1..n forward. */
  gear = 1;
  automatic = true;
  /** Driven tyre radius, so the automatic can tell road speed from wheelspin. */
  wheelRadius = 0.32;
  shiftTimer = 0;
  clutchLocked = false;
  private targetGear = 1;
  private gearHold = 0;

  // Telemetry
  clutchEngagement = 0;
  clutchTorque = 0; // N·m at the engine side
  diffLockTorque = 0; // N·m moved from the faster to the slower rear wheel
  throttleOut = 0;
  engineTorque = 0;
  limiter = false;

  constructor(engine: EngineParams, gearbox: GearboxParams, diff: DiffParams) {
    this.engine = engine;
    this.gearbox = gearbox;
    this.diff = diff;
    this.engineOmega = engine.idleRpm / RAD_TO_RPM;
  }

  get rpm(): number {
    return this.engineOmega * RAD_TO_RPM;
  }

  get topGear(): number {
    return this.gearbox.ratios.length;
  }

  get shifting(): boolean {
    return this.shiftTimer > 0;
  }

  /** Total ratio engine:wheel for a gear (negative in reverse). */
  ratio(gear: number = this.gear): number {
    const g = this.gearbox;
    if (gear === 0) return 0;
    if (gear < 0) return -g.reverse * g.finalDrive;
    return g.ratios[gear - 1] * g.finalDrive;
  }

  reset(): void {
    this.engineOmega = this.engine.idleRpm / RAD_TO_RPM;
    this.gear = this.targetGear = 1;
    this.shiftTimer = 0;
    this.gearHold = 0;
    this.clutchLocked = false;
  }

  shiftTo(gear: number): void {
    const g = clamp(gear, -1, this.topGear);
    if (g === this.gear && !this.shifting) return;
    this.targetGear = g;
    this.gear = 0; // neutral while the clutch is out
    this.shiftTimer = this.gearbox.shiftTime;
  }

  /** Manual shift request (sequential: R ↔ N ↔ 1 ↔ 2 …). */
  shift(delta: 1 | -1): void {
    const from = this.shifting ? this.targetGear : this.gear;
    this.shiftTo(from + delta);
  }

  /**
   * Automatic gear choice. Also implements "hold brake at standstill to
   * reverse": in reverse, the pedals swap so the brake key drives backwards.
   */
  automaticPedals(dt: number, forwardSpeed: number, throttleIn: number, brakeIn: number): { throttle: number; brake: number } {
    if (!this.automatic) return { throttle: throttleIn, brake: brakeIn };
    const current = this.shifting ? this.targetGear : this.gear;
    if (!this.shifting) {
      const rpm = this.rpm;
      if (current >= 1) {
        if (forwardSpeed < 0.8 && brakeIn > 0.3 && throttleIn < 0.05) {
          this.gearHold += dt;
          if (this.gearHold > 0.35) {
            this.gearHold = 0;
            this.shiftTo(-1);
          }
        } else {
          this.gearHold = 0;
          // Upshift on engine rpm, but only if the road speed agrees: a real
          // gearbox controller ignores rpm that comes from wheelspin.
          const roadRpm = (Math.max(0, forwardSpeed) / this.wheelRadius) * this.ratio(current) * RAD_TO_RPM;
          if (rpm > this.gearbox.upshiftRpm && roadRpm > this.gearbox.upshiftRpm - 1200 && throttleIn > 0.2 && current < this.topGear) {
            this.shiftTo(current + 1);
          } else if (current > 1) {
            const lowerRpm = (rpm * this.ratio(current - 1)) / this.ratio(current);
            const threshold = throttleIn > 0.6 ? 4300 : this.gearbox.downshiftRpm;
            if (rpm < threshold && lowerRpm < this.gearbox.upshiftRpm - 900) this.shiftTo(current - 1);
          }
        }
      } else if (current === -1) {
        if (forwardSpeed > -0.8 && throttleIn > 0.3 && brakeIn < 0.05) {
          this.gearHold += dt;
          if (this.gearHold > 0.2) {
            this.gearHold = 0;
            this.shiftTo(1);
          }
        } else this.gearHold = 0;
      } else {
        this.shiftTo(1);
      }
    }
    const reversing = (this.shifting ? this.targetGear : this.gear) === -1;
    return reversing ? { throttle: brakeIn, brake: throttleIn } : { throttle: throttleIn, brake: brakeIn };
  }

  /**
   * Advances engine and wheel spin by one step.
   * Wheel order: [FL, FR, RL, RR]; whichever pair is flagged `driven` gets the torque.
   */
  step(dt: number, wheels: SpinningWheel[], throttleIn: number, declutch: boolean): void {
    const e = this.engine;

    // --- Gear change timing -------------------------------------------------
    if (this.shiftTimer > 0) {
      this.shiftTimer -= dt;
      if (this.shiftTimer <= 0) {
        this.shiftTimer = 0;
        this.gear = this.targetGear;
      }
    }

    // --- Engine torque --------------------------------------------------------
    const rpm = this.rpm;
    let throttle = this.shifting ? 0 : throttleIn;
    this.limiter = rpm > e.limiterRpm;
    if (this.limiter) throttle = 0; // fuel cut
    // Idle controller keeps the engine alive.
    if (rpm < e.idleRpm) throttle = Math.max(throttle, clamp((e.idleRpm - rpm) / 300, 0, 0.5));
    // Published torque curves are net (friction already taken off), so at full
    // throttle the engine makes exactly the curve; off throttle, friction is
    // what you feel as engine braking.
    const friction = rpm > 1 ? e.frictionTorque + e.frictionPerRpm * rpm : 0;
    this.engineTorque = throttle * (torqueAt(e, rpm) + friction) - friction;
    this.throttleOut = throttle;
    let we = this.engineOmega + (this.engineTorque / e.inertia) * dt;

    // --- Wheels spin up or down from the road torque ---------------------------
    for (const w of wheels) w.omega += (w.tyreTorque / w.inertia) * dt;

    // --- Clutch ----------------------------------------------------------------
    // An automatic clutch, driven like a person would:
    //  - Pulling away, it starts to bite at an rpm that rises with throttle
    //    (idle creep at no throttle, ~2600 rpm at full), and slips until the
    //    gearbox catches up with the engine.
    //  - Once engine and gearbox turn at the same speed it locks, and stays
    //    locked until the car is nearly stopped, a shift starts, or the
    //    handbrake dips it.
    const ratio = this.ratio();
    const [L, R] = wheels[0].driven ? [wheels[0], wheels[1]] : [wheels[2], wheels[3]];
    const wGearbox = ((L.omega + R.omega) / 2) * ratio;
    const gearboxRpm = wGearbox * RAD_TO_RPM;
    if (ratio === 0 || declutch || gearboxRpm < e.idleRpm + 100) this.clutchLocked = false;
    else if (Math.abs(rpm - gearboxRpm) < 150) this.clutchLocked = true;
    const bite = e.idleRpm + 100 + 1600 * throttle;
    const engagement = ratio === 0 || declutch ? 0 : this.clutchLocked ? 1 : clamp((rpm - bite) / 900, 0, 1);
    this.clutchEngagement = engagement;
    this.clutchTorque = 0;
    if (engagement > 0) {
      const iDriveline = (L.inertia + R.inertia) / (ratio * ratio);
      let J = (we - wGearbox) / (1 / e.inertia + 1 / iDriveline);
      const cap = this.gearbox.clutchCapacity * engagement * dt;
      J = clamp(J, -cap, cap);
      we -= J / e.inertia;
      // Gear and diff friction: under drive, part of the torque never reaches the wheels.
      const Jw = J > 0 ? J * this.gearbox.efficiency : J;
      // An open differential splits torque equally between the two sides.
      L.omega += (Jw * ratio) / 2 / L.inertia;
      R.omega += (Jw * ratio) / 2 / R.inertia;
      this.clutchTorque = J / dt;
    }

    // --- Differential lock ------------------------------------------------------
    // Open: no lock, the lightly loaded wheel spins up. Welded: both sides always
    // turn together. LSD: lock up to preload + lock% × drive torque.
    this.diffLockTorque = 0;
    const d = this.diff;
    if (d.type !== 'open') {
      const driveTorque = Math.abs(this.clutchTorque * ratio);
      const onPower = this.clutchTorque * Math.sign(ratio || 1) >= 0;
      const cap = d.type === 'welded' ? Infinity : (d.preload + (onPower ? d.powerLock : d.coastLock) * driveTorque) * dt;
      let J = (L.omega - R.omega) / (1 / L.inertia + 1 / R.inertia);
      J = clamp(J, -cap, cap);
      L.omega -= J / L.inertia;
      R.omega += J / R.inertia;
      this.diffLockTorque = J / dt;
    }

    // --- Brakes -------------------------------------------------------------------
    // Friction can slow a wheel to zero but never spin it backwards.
    for (const w of wheels) {
      const dw = (w.brakeTorque / w.inertia) * dt;
      if (Math.abs(w.omega) <= dw) w.omega = 0;
      else w.omega -= Math.sign(w.omega) * dw;
    }

    this.engineOmega = Math.max(we, 0);
  }
}
