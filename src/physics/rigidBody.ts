import { Quaternion, Vector3 } from 'three';

const _a = new Vector3();
const _b = new Vector3();
const _q = new Quaternion();
const _qInv = new Quaternion();

/**
 * A minimal 6-degree-of-freedom rigid body.
 *
 * Body frame (same as three.js cameras): +X = right, +Y = up, −Z = forward.
 * The body origin is the centre of gravity (CG).
 *
 * Forces are accumulated during a step and integrated with semi-implicit
 * Euler (update velocity first, then position with the new velocity),
 * which is cheap and stable enough at 240 Hz.
 */
export class RigidBody {
  readonly mass: number;
  readonly invMass: number;
  /** Principal moments of inertia in the body frame (kg·m²): x = pitch, y = yaw, z = roll. */
  readonly inertia: Vector3;

  readonly position = new Vector3();
  readonly velocity = new Vector3();
  readonly orientation = new Quaternion();
  /** Angular velocity in world frame (rad/s). */
  readonly angularVelocity = new Vector3();

  private readonly force = new Vector3();
  private readonly torque = new Vector3();

  constructor(mass: number, inertia: Vector3) {
    this.mass = mass;
    this.invMass = 1 / mass;
    this.inertia = inertia.clone();
  }

  clearForces(): void {
    this.force.set(0, 0, 0);
    this.torque.set(0, 0, 0);
  }

  addForce(f: Vector3): void {
    this.force.add(f);
  }

  /** A force applied away from the CG also creates a torque: τ = r × F. */
  addForceAtPoint(f: Vector3, point: Vector3): void {
    this.force.add(f);
    _a.subVectors(point, this.position).cross(f);
    this.torque.add(_a);
  }

  /** Velocity of a point fixed to the body: v + ω × r. */
  pointVelocity(point: Vector3, out: Vector3): Vector3 {
    _a.subVectors(point, this.position);
    return out.crossVectors(this.angularVelocity, _a).add(this.velocity);
  }

  localToWorld(local: Vector3, out: Vector3): Vector3 {
    return out.copy(local).applyQuaternion(this.orientation).add(this.position);
  }

  localDirToWorld(dir: Vector3, out: Vector3): Vector3 {
    return out.copy(dir).applyQuaternion(this.orientation);
  }

  worldDirToLocal(dir: Vector3, out: Vector3): Vector3 {
    _qInv.copy(this.orientation).invert();
    return out.copy(dir).applyQuaternion(_qInv);
  }

  /** out = I⁻¹·v with the inertia tensor expressed in world frame. */
  applyInvInertia(v: Vector3, out: Vector3): Vector3 {
    this.worldDirToLocal(v, out);
    out.set(out.x / this.inertia.x, out.y / this.inertia.y, out.z / this.inertia.z);
    return out.applyQuaternion(this.orientation);
  }

  /** Instant change of momentum at a point (used for wall hits). */
  applyImpulse(j: Vector3, point: Vector3): void {
    this.velocity.addScaledVector(j, this.invMass);
    _a.subVectors(point, this.position).cross(j);
    this.applyInvInertia(_a, _b);
    this.angularVelocity.add(_b);
  }

  /** 1 / effective mass felt by an impulse along n at a point (rotation included). */
  invMassAlong(n: Vector3, point: Vector3): number {
    const r = _a.subVectors(point, this.position);
    const rn = _b.crossVectors(r, n);
    this.applyInvInertia(rn, rn);
    rn.cross(r);
    return this.invMass + rn.dot(n);
  }

  integrate(dt: number): void {
    // Linear motion.
    this.velocity.addScaledVector(this.force, this.invMass * dt);
    this.position.addScaledVector(this.velocity, dt);

    // Angular motion is solved in the body frame, where the inertia tensor is
    // diagonal. Euler's equations: I·dω/dt = τ − ω × (I·ω).
    _qInv.copy(this.orientation).invert();
    const w = _a.copy(this.angularVelocity).applyQuaternion(_qInv);
    const t = _b.copy(this.torque).applyQuaternion(_qInv);
    const I = this.inertia;
    const lx = I.x * w.x;
    const ly = I.y * w.y;
    const lz = I.z * w.z;
    const gx = w.y * lz - w.z * ly;
    const gy = w.z * lx - w.x * lz;
    const gz = w.x * ly - w.y * lx;
    w.x += ((t.x - gx) / I.x) * dt;
    w.y += ((t.y - gy) / I.y) * dt;
    w.z += ((t.z - gz) / I.z) * dt;
    this.angularVelocity.copy(w).applyQuaternion(this.orientation);

    // Orientation: dq/dt = ½·ω·q, then renormalise.
    const av = this.angularVelocity;
    const q = this.orientation;
    _q.set(av.x, av.y, av.z, 0).multiply(q);
    q.set(q.x + 0.5 * dt * _q.x, q.y + 0.5 * dt * _q.y, q.z + 0.5 * dt * _q.z, q.w + 0.5 * dt * _q.w);
    q.normalize();
  }
}
