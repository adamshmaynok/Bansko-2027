import type { Vector3 } from 'three';
import type { DiffParams, EngineParams, GearboxParams } from './drivetrain';
import type { TyreParams } from './tyre';

/** Everything the physics needs for one axle. Left and right wheels mirror each other. */
export interface AxleParams {
  /** Suspension top mount of the RIGHT wheel, body frame, relative to the CG (m). */
  mountX: number;
  mountY: number;
  mountZ: number;

  // Spring and damper (wheel rates: motion ratio already applied).
  springRate: number; // N/m
  freeLength: number; // m, spring length at zero force (sets ride height)
  staticLength: number; // m, mount-to-wheel-centre length at rest
  minLength: number; // m, bump stop
  maxLength: number; // m, full droop
  bumpDamping: number; // N·s/m while compressing
  reboundDamping: number; // N·s/m while extending
  bumpStopRate: number; // N/m
  bumpStopProgressive: number; // N/m²
  arbRate: number; // N/m of left/right difference

  // Alignment.
  camber: number; // rad, negative = top of the wheel leans in
  toe: number; // rad, positive = toe-in
  camberGain: number; // rad of camber per m of bump (negative: gains negative camber)

  tyre: TyreParams;
  wheelInertia: number; // kg·m², wheel + tyre (+ driveline share for driven wheels)
  brakeTorque: number; // N·m per wheel at full pedal
  driven: boolean;
}

export interface VehicleParams {
  mass: number;
  inertia: Vector3; // pitch, yaw, roll
  front: AxleParams;
  rear: AxleParams;
  engine: EngineParams;
  gearbox: GearboxParams;
  diff: DiffParams;
  handbrakeTorque: number; // N·m per rear wheel
  steeringLock: number; // rad
  dragArea: number; // Cd·A (m²)
  downforceFront: number; // Cl·A at the front axle (m²)
  downforceRear: number; // Cl·A at the rear axle (m²)
  rollingResistance: number; // Crr
  /** Collision box half-extents (m) for wall contact. */
  halfLength: number;
  halfWidth: number;
}
