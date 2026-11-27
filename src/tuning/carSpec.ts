import { DEG } from '../physics/constants';
import type { EngineParams, GearboxParams } from '../physics/drivetrain';

/**
 * The base car: an invented front-engine, rear-drive two-door coupe,
 * loosely in the spirit of late-90s Japanese sports cars. Every number here
 * is a plausible value, not a copy of a real model.
 *
 * Change these to make a different car. The garage tune sits on top.
 */
export const CAR = {
  name: 'KR-20 coupe',
  mass: 1250, // kg with driver
  frontWeight: 0.52, // share of the weight on the front axle
  wheelbase: 2.53, // m
  baseTrackFront: 1.48, // m, wheel centre to wheel centre at the stock offset
  baseTrackRear: 1.5,
  stockOffset: 0.035, // m (ET35)
  cgHeight: 0.48, // m above the road with stock ride height and tyres
  stockTyreRadius: 0.317, // m, 225/45 R17
  inertia: { pitch: 1750, yaw: 1950, roll: 430 }, // kg·m²
  bodyHalfWidth: 0.865, // m, outside of the fenders
  halfLength: 2.17,

  suspension: {
    staticLength: 0.3, // m mount-to-wheel-centre at stock ride height
    bumpTravel: 0.09, // m from stock ride height to the bump stop
    droopTravel: 0.11, // m from stock ride height to full droop
    camberGain: -0.18, // rad per m of bump (≈ −1° per 100 mm): strut-like
    bumpStopRate: 160_000,
    bumpStopProgressive: 9_000_000,
  },

  /** Wheel arch: used for fender gap and fitment readouts. */
  archTopAboveGround: 0.669, // m at stock ride height

  engine: {
    // 2.0-litre turbo four, ~200 kW (270 hp).
    torqueCurve: [
      [800, 150], [1500, 200], [2500, 270], [3500, 345], [4500, 380],
      [5500, 375], [6500, 350], [7300, 320], [8000, 280], [8500, 220],
    ],
    idleRpm: 900,
    redlineRpm: 7800,
    limiterRpm: 8100,
    inertia: 0.2,
    frictionTorque: 18,
    frictionPerRpm: 0.0055,
  } satisfies EngineParams,

  gearbox: {
    ratios: [3.6, 2.2, 1.55, 1.2, 1.0, 0.83],
    reverse: 3.3,
    finalDrive: 4.1,
    shiftTime: 0.16,
    upshiftRpm: 7500,
    downshiftRpm: 2700,
    clutchCapacity: 620,
    efficiency: 0.88,
  } satisfies GearboxParams,

  brakes: { front: 2100, rear: 1250, handbrake: 2600 }, // N·m per wheel
  steeringLock: 34 * DEG,
  dragArea: 0.66, // Cd·A, m²
  rollingResistance: 0.012,

  /** Tyre compound: a road-legal performance tyre. */
  tyre: {
    muLong: 1.12,
    muLat: 1.06,
    nominalLoad: 3200, // N, for a 225 mm tyre; scales with width
    loadSensitivity: 0.16,
    peakSlipRatio: 0.1,
    peakSlipAngle: 6.5 * DEG, // for a 45-series sidewall
    shapeLong: 1.45,
    shapeLat: 1.35,
    relaxLong: 0.25,
    relaxLat: 0.45,
    camberThrust: 0.1,
    camberOptimum: 2.5 * DEG,
    camberLatLoss: 9,
    camberLongLoss: 11,
  },
} as const;
