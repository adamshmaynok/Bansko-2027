import { Quaternion, Vector3 } from 'three';
import { AIR_DENSITY, clamp, GRAVITY } from './constants';
import { Drivetrain, type SpinningWheel } from './drivetrain';
import { newGroundSample, type Ground, type GroundSample, type WallHit } from './ground';
import type { AxleParams, VehicleParams } from './params';
import { RigidBody } from './rigidBody';
import { emptyTyreForces, tyreForce, type TyreForces } from './tyre';

/** Final inputs after the driver aids (see game/driverInput.ts). */
export interface VehicleControls {
  steer: number; // rad at the road wheels, positive = left
  throttle: number; // 0..1
  brake: number; // 0..1
  handbrake: number; // 0..1
}

export class Wheel implements SpinningWheel {
  readonly index: number;
  readonly axle: AxleParams;
  readonly isFront: boolean;
  /** −1 left, +1 right. */
  readonly side: -1 | 1;
  readonly mountLocal: Vector3;
  readonly driven: boolean;
  readonly inertia: number;

  // Suspension
  length: number;
  prevLength: number;
  suspensionVelocity = 0;
  suspensionForce = 0; // N along the strut, includes anti-roll bar
  onGround = false;
  onBumpStop = false;
  readonly contact = new Vector3();
  readonly normal = new Vector3(0, 1, 0);
  surfaceGrip = 1;

  // Wheel spin
  omega = 0; // rad/s
  spinAngle = 0; // rad, for drawing
  tyreTorque = 0;
  brakeTorque = 0;

  // Tyre
  steerAngle = 0; // rad incl. toe
  camberBody = 0; // rad relative to the body (static + gain)
  camberGround = 0; // rad relative to the road (body roll included)
  sigmaX = 0; // relaxed slip ratio
  sigmaY = 0; // relaxed tan(slip angle)
  load = 0; // N
  readonly forces: TyreForces = emptyTyreForces();

  constructor(index: number, axle: AxleParams, isFront: boolean, side: -1 | 1) {
    this.index = index;
    this.axle = axle;
    this.isFront = isFront;
    this.side = side;
    this.driven = axle.driven;
    this.inertia = axle.wheelInertia;
    this.mountLocal = new Vector3(axle.mountX * side, axle.mountY, axle.mountZ);
    this.length = this.prevLength = axle.staticLength;
  }

  get slipAngle(): number {
    return Math.atan(this.sigmaY);
  }

  get slipRatio(): number {
    return this.sigmaX;
  }

  /** Wheel centre in the body frame (used to draw the wheel). */
  centreLocal(out: Vector3): Vector3 {
    return out.set(this.mountLocal.x, this.mountLocal.y - this.length, this.mountLocal.z);
  }
}

// Scratch objects: the step allocates nothing.
const _mount = new Vector3();
const _down = new Vector3();
const _up = new Vector3();
const _fwd = new Vector3();
const _side = new Vector3();
const _vel = new Vector3();
const _f = new Vector3();
const _tmp = new Vector3();
const _wheelUp = new Vector3();
const _p = new Vector3();
const _n = new Vector3();
const _t = new Vector3();
const _prevVel = new Vector3();
const _sample: GroundSample = newGroundSample();
const _hit: WallHit = { depth: 0, nx: 0, nz: 0 };

export class Vehicle {
  readonly params: VehicleParams;
  readonly body: RigidBody;
  readonly wheels: Wheel[];
  readonly drivetrain: Drivetrain;
  readonly controls: VehicleControls = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };

  // Telemetry
  readonly accelLocal = new Vector3(); // m/s² in body frame
  aeroDownforce = 0;
  wallImpact = 0; // m/s closing speed of the latest wall hit
  time = 0;

  constructor(params: VehicleParams) {
    this.params = params;
    this.body = new RigidBody(params.mass, params.inertia);
    const f = params.front;
    const r = params.rear;
    this.wheels = [new Wheel(0, f, true, -1), new Wheel(1, f, true, 1), new Wheel(2, r, false, -1), new Wheel(3, r, false, 1)];
    this.drivetrain = new Drivetrain(params.engine, params.gearbox, params.diff);
    this.drivetrain.wheelRadius = (f.driven ? f : r).tyre.radius;
  }

  /** Static ride height of the CG above flat ground. */
  get restHeight(): number {
    const f = this.params.front;
    const r = this.params.rear;
    const hf = f.tyre.radius + f.staticLength - f.mountY;
    const hr = r.tyre.radius + r.staticLength - r.mountY;
    // CG sits between the axles in proportion to the weight split.
    const frontShare = r.mountZ / (r.mountZ - f.mountZ);
    return hf * frontShare + hr * (1 - frontShare);
  }

  /** Place the car at rest. `yaw` is the heading angle about +Y. */
  reset(x: number, groundY: number, z: number, yaw: number): void {
    const b = this.body;
    b.position.set(x, groundY + this.restHeight + 0.01, z);
    b.orientation.setFromAxisAngle(new Vector3(0, 1, 0), yaw);
    b.velocity.set(0, 0, 0);
    b.angularVelocity.set(0, 0, 0);
    for (const w of this.wheels) {
      w.length = w.prevLength = w.axle.staticLength;
      w.omega = w.sigmaX = w.sigmaY = 0;
    }
    this.drivetrain.reset();
  }

  get forwardSpeed(): number {
    return this.body.localDirToWorld(_tmp.set(0, 0, -1), _tmp).dot(this.body.velocity);
  }

  get speed(): number {
    return this.body.velocity.length();
  }

  step(dt: number, ground: Ground): void {
    const b = this.body;
    const c = this.controls;
    b.clearForces();
    _prevVel.copy(b.velocity);
    b.localDirToWorld(_up.set(0, 1, 0), _up);
    _down.copy(_up).negate();

    // 1. Suspension: one ray per wheel, straight down the strut.
    for (const w of this.wheels) this.suspension(w, dt, ground);

    // 2. Anti-roll bars push down the extended side and up the compressed side.
    this.antiRoll(this.wheels[0], this.wheels[1]);
    this.antiRoll(this.wheels[2], this.wheels[3]);

    // 3. Tyres. Load = strut force; slips come from how the contact patch moves.
    for (const w of this.wheels) {
      const toeIn = w.axle.toe * w.side; // toe-in: left wheel points right (−), right wheel points left (+)
      w.steerAngle = (w.isFront ? c.steer : 0) + toeIn;
      this.tyre(w, dt);
    }

    // 4. Drivetrain: engine, clutch, diff, brakes update wheel spin.
    const p = this.params;
    for (const w of this.wheels) {
      w.brakeTorque = c.brake * w.axle.brakeTorque + (w.isFront ? 0 : c.handbrake * p.handbrakeTorque);
    }
    // Pulling the handbrake also dips the clutch, as drifters do.
    this.drivetrain.step(dt, this.wheels, c.throttle, c.handbrake > 0.1);
    for (const w of this.wheels) w.spinAngle = (w.spinAngle + w.omega * dt) % (Math.PI * 2);

    // 5. Aerodynamics, rolling resistance and gravity.
    this.aero();
    b.addForce(_f.set(0, -p.mass * GRAVITY, 0));

    // 6. Integrate, then resolve wall hits.
    b.integrate(dt);
    this.walls(ground);

    this.accelLocal.subVectors(b.velocity, _prevVel).divideScalar(dt);
    b.worldDirToLocal(this.accelLocal, this.accelLocal);
    this.time += dt;
  }

  private suspension(w: Wheel, dt: number, ground: Ground): void {
    const b = this.body;
    const a = w.axle;
    const R = a.tyre.radius;
    b.localToWorld(w.mountLocal, _mount);

    // Ray from the mount along the strut until it meets the ground.
    // The ground is a height field, so two refinement passes are plenty.
    const dy = _down.y < -0.2 ? _down.y : -0.2;
    ground.sample(_mount.x, _mount.z, _sample);
    let t = (_mount.y - _sample.height) / -dy;
    for (let i = 0; i < 2; i++) {
      ground.sample(_mount.x + _down.x * t, _mount.z + _down.z * t, _sample);
      t = (_mount.y - _sample.height) / -dy;
    }

    const len = t - R;
    w.prevLength = w.length;
    if (len >= a.maxLength) {
      // Wheel hangs at full droop, not touching the road.
      w.length = a.maxLength;
      w.onGround = false;
      w.onBumpStop = false;
      w.suspensionForce = 0;
      w.suspensionVelocity = 0;
      return;
    }
    w.onGround = true;
    w.length = len;
    w.normal.copy(_sample.normal);
    w.surfaceGrip = _sample.grip;
    w.contact.copy(_mount).addScaledVector(_down, t);

    // Spring: Hooke's law from the free length. Ride height = where it balances the weight.
    const spring = a.springRate * (a.freeLength - len);
    // Damper: resists strut speed, stiffer in rebound than in bump (usual road setup).
    const v = clamp((w.length - w.prevLength) / dt, -6, 6);
    w.suspensionVelocity = v;
    const damper = -(v < 0 ? a.bumpDamping : a.reboundDamping) * v;
    // Bump stop: a stiff, progressive rubber block when the travel runs out.
    let bumpStop = 0;
    const intrusion = a.minLength - len;
    w.onBumpStop = intrusion > 0;
    if (intrusion > 0) bumpStop = a.bumpStopRate * intrusion + a.bumpStopProgressive * intrusion * intrusion - 2500 * v;
    w.suspensionForce = spring + damper + bumpStop;
  }

  private antiRoll(left: Wheel, right: Wheel): void {
    // Left more compressed (shorter) → force pushes the left corner up, right corner down.
    const f = left.axle.arbRate * (right.length - left.length);
    if (left.onGround) left.suspensionForce += f;
    if (right.onGround) right.suspensionForce -= f;
  }

  private tyre(w: Wheel, dt: number): void {
    const b = this.body;
    const a = w.axle;
    const p = a.tyre;

    // Camber relative to the body: static setting plus camber gain from bump travel.
    w.camberBody = a.camber + a.camberGain * (a.staticLength - w.length);

    if (!w.onGround) {
      w.load = 0;
      w.tyreTorque = 0;
      w.sigmaX *= 0.9;
      w.sigmaY *= 0.9;
      w.forces.fx = w.forces.fy = w.forces.usage = w.forces.slipNorm = 0;
      return;
    }
    const load = Math.max(0, w.suspensionForce);
    w.load = load;

    // Wheel heading in the body frame, rotated by steer + toe about the body's up axis.
    const sd = Math.sin(w.steerAngle);
    const cd = Math.cos(w.steerAngle);
    b.localDirToWorld(_fwd.set(-sd, 0, -cd), _fwd);
    const n = w.normal;
    _fwd.addScaledVector(n, -_fwd.dot(n)).normalize(); // lay it flat on the road
    _side.crossVectors(_fwd, n); // wheel's right axis on the road

    // Contact patch velocity split into rolling and sideways components.
    b.pointVelocity(w.contact, _vel);
    const vx = _vel.dot(_fwd);
    const vy = _vel.dot(_side);
    const absVx = Math.abs(vx);

    // Relaxation: the tyre carcass needs some rolling distance to build up slip.
    // Implicit Euler form, so it is stable even when the car is stopped.
    const slipVel = w.omega * p.radius - vx;
    const kx = dt / p.relaxLong;
    const ky = dt / p.relaxLat;
    w.sigmaX = clamp((w.sigmaX + kx * slipVel) / (1 + kx * absVx), -4, 4);
    w.sigmaY = clamp((w.sigmaY + ky * vy) / (1 + ky * absVx), -6, 6);
    // Near standstill the relaxed slip acts like a spring; a little damping stops it ringing.
    const low = clamp(1 - absVx / 4, 0, 1);
    const sx = w.sigmaX + low * 0.02 * slipVel;
    const sy = w.sigmaY + low * 0.08 * vy;

    // Camber at the road: the wheel's up vector, tilted by camber about its heading,
    // then measured against the road's sideways axis (body roll included for free).
    const inward = -w.side; // +1: the car's centre is to this wheel's right
    const rx = cd; // wheel right axis in body frame: (cos δ, 0, −sin δ)
    const rz = -sd;
    const sinT = Math.sin(-w.camberBody) * inward;
    const cosT = Math.cos(w.camberBody);
    b.localDirToWorld(_wheelUp.set(rx * sinT, cosT, rz * sinT), _wheelUp);
    const leanRight = clamp(_wheelUp.dot(_side), -1, 1);
    w.camberGround = Math.asin(leanRight) * (w.side < 0 ? -1 : 1);

    tyreForce(sx, sy, load, w.surfaceGrip, leanRight, p, w.forces);
    const fx = w.forces.fx;
    const fy = w.forces.fy;

    // Apply: tyre forces at the contact patch (this is what makes weight transfer:
    // the force acts at road level, below the CG), strut force along the strut.
    _f.copy(_fwd).multiplyScalar(fx).addScaledVector(_side, fy).addScaledVector(_up, w.suspensionForce);
    b.addForceAtPoint(_f, w.contact);

    // Rolling resistance as a torque on the wheel.
    const rr = this.params.rollingResistance * load * p.radius * Math.tanh(w.omega * 2);
    w.tyreTorque = -fx * p.radius - rr;
  }

  private aero(): void {
    const b = this.body;
    const p = this.params;
    const v = b.velocity;
    const speed = v.length();
    const q = 0.5 * AIR_DENSITY * speed * speed;
    if (speed > 0.01) b.addForce(_f.copy(v).multiplyScalar(-q * p.dragArea / speed));
    const down = _f.copy(_up).multiplyScalar(-q);
    this.aeroDownforce = q * (p.downforceFront + p.downforceRear);
    if (p.downforceFront > 0) b.addForceAtPoint(_t.copy(down).multiplyScalar(p.downforceFront), b.localToWorld(_p.set(0, 0, p.front.mountZ), _p));
    if (p.downforceRear > 0) b.addForceAtPoint(_t.copy(down).multiplyScalar(p.downforceRear), b.localToWorld(_p.set(0, 0, p.rear.mountZ), _p));
  }

  /** Box corners against the track barriers: impulse with restitution and friction. */
  private walls(ground: Ground): void {
    const b = this.body;
    const hl = this.params.halfLength;
    const hw = this.params.halfWidth;
    this.wallImpact = 0;
    const pts = [
      [-hw, -hl], [hw, -hl], [-hw, hl], [hw, hl],
      [-hw, 0], [hw, 0], [-hw, -hl * 0.5], [hw, -hl * 0.5], [-hw, hl * 0.5], [hw, hl * 0.5],
    ];
    for (const [x, z] of pts) {
      b.localToWorld(_p.set(x, -0.1, z), _p);
      if (!ground.wallContact(_p.x, _p.z, _hit)) continue;
      _n.set(_hit.nx, 0, _hit.nz);
      b.position.addScaledVector(_n, _hit.depth * 0.8);
      _p.addScaledVector(_n, _hit.depth * 0.8);
      b.pointVelocity(_p, _vel);
      const vn = _vel.dot(_n);
      if (vn >= 0) continue;
      this.wallImpact = Math.max(this.wallImpact, -vn);
      const restitution = 0.25;
      const jn = (-(1 + restitution) * vn) / b.invMassAlong(_n, _p);
      b.applyImpulse(_tmp.copy(_n).multiplyScalar(jn), _p);
      // Scraping friction along the wall.
      b.pointVelocity(_p, _vel);
      _t.copy(_vel).addScaledVector(_n, -_vel.dot(_n));
      _t.y = 0;
      const vt = _t.length();
      if (vt > 1e-4) {
        _t.divideScalar(vt);
        const jt = Math.min(vt / b.invMassAlong(_t, _p), 0.35 * jn);
        b.applyImpulse(_tmp.copy(_t).multiplyScalar(-jt), _p);
      }
    }
  }

  /** Snapshot for drawing between physics steps. */
  copyPose(position: Vector3, orientation: Quaternion): void {
    position.copy(this.body.position);
    orientation.copy(this.body.orientation);
  }
}
