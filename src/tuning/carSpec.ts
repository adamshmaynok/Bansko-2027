import { DEG } from '../physics/constants';
import type { EngineParams, GearboxParams } from '../physics/drivetrain';
import type { Tune } from './tune';
import type { EngineVoice } from '../audio/carAudio';

/**
 * The cars. Each one is a set of real-world-style numbers: mass, weight
 * split, dimensions, engine, gearing, tyres. The garage tune sits on top.
 *
 * Three are modelled on the published dimensions and performance of common
 * real cars (see README); they carry no brand names or badges. The KR-20 is
 * the original invented coupe.
 */
export type CarId = 'octavia' | 'liftback' | 'hothatch' | 'v6coupe' | 'kr20';
export type Drive = 'front' | 'rear';

export interface TyreCompound {
  muLong: number;
  muLat: number;
  nominalLoad: number; // N, for a 225 mm tyre; scales with width
  loadSensitivity: number;
  peakSlipRatio: number;
  peakSlipAngle: number; // rad, for a 45-series sidewall
  shapeLong: number;
  shapeLat: number;
  relaxLong: number;
  relaxLat: number;
  camberThrust: number;
  camberOptimum: number;
  camberLatLoss: number;
  camberLongLoss: number;
}

export interface CarSpec {
  id: CarId;
  name: string;
  blurb: string;
  drive: Drive;
  mass: number; // kg with driver
  frontWeight: number; // share of the weight on the front axle
  wheelbase: number; // m
  baseTrackFront: number; // m, wheel centre to wheel centre at the stock offset
  baseTrackRear: number;
  stockOffset: number; // m (ET) the base track is measured with
  cgHeight: number; // m above the road at stock ride height and tyres
  inertia: { pitch: number; yaw: number; roll: number }; // kg·m²
  length: number; // m
  width: number; // m, body (no mirrors)
  height: number; // m
  suspension: {
    staticLength: number;
    bumpTravel: number;
    droopTravel: number;
    camberGain: number; // rad per m of bump
    bumpStopRate: number;
    bumpStopProgressive: number;
  };
  engine: EngineParams;
  gearbox: GearboxParams;
  brakes: { front: number; rear: number; handbrake: number }; // N·m per wheel
  steeringLock: number; // rad
  dragArea: number; // Cd·A, m²
  rollingResistance: number;
  tyre: TyreCompound;
  /** Factory settings and looks. */
  stock: Omit<Tune, 'car'>;
  /** What the engine sounds like. */
  sound: EngineVoice;
}

const SUSPENSION = {
  staticLength: 0.3,
  bumpTravel: 0.09,
  droopTravel: 0.11,
  camberGain: -0.18, // ≈ −1° per 100 mm: strut-like
  bumpStopRate: 160_000,
  bumpStopProgressive: 9_000_000,
};

const TOURING: TyreCompound = {
  muLong: 1.04, muLat: 0.98, nominalLoad: 3200, loadSensitivity: 0.16,
  peakSlipRatio: 0.11, peakSlipAngle: 7 * DEG, shapeLong: 1.45, shapeLat: 1.35,
  relaxLong: 0.25, relaxLat: 0.5, camberThrust: 0.1, camberOptimum: 2.5 * DEG,
  camberLatLoss: 9, camberLongLoss: 11,
};

const PERFORMANCE: TyreCompound = {
  ...TOURING,
  muLong: 1.12, muLat: 1.06, peakSlipRatio: 0.1, peakSlipAngle: 6.5 * DEG, relaxLat: 0.45,
};

const LOOKS = {
  lip: 'none', skirts: 'none', diffuser: 'none', wing: 'none', finish: 'metallic', roof: 'body', windowTint: 0.35,
  livery: 'none', liveryColor: '#1d1f24', liveryColor2: '#e8e8e8', underglow: 'off',
} as const;

export const CARS: Record<CarId, CarSpec> = {
  octavia: {
    id: 'octavia',
    sound: { cylinders: 4, turbo: true, rasp: 0.45 },
    name: 'Škoda Octavia RS (2020)',
    blurb: 'Real car: 2.0 TSI, 245 PS, 370 N·m, 7-speed DSG, front-wheel drive with electronic limited-slip diff. 3D model "low-poly Škoda Octavia RS 2020" by D_U (CC BY 4.0).',
    drive: 'front',
    mass: 1520, // 1,445 kg kerb + driver
    frontWeight: 0.61,
    wheelbase: 2.686,
    baseTrackFront: 1.541,
    baseTrackRear: 1.535,
    stockOffset: 0.049,
    cgHeight: 0.54,
    inertia: { pitch: 2350, yaw: 2500, roll: 530 },
    length: 4.689,
    width: 1.829,
    height: 1.457,
    suspension: SUSPENSION,
    engine: {
      torqueCurve: [[700, 200], [1600, 370], [4300, 370], [5000, 350], [6000, 295], [6500, 265], [7000, 160]],
      idleRpm: 750, redlineRpm: 6500, limiterRpm: 6700, inertia: 0.17, frictionTorque: 16, frictionPerRpm: 0.0052,
    },
    gearbox: {
      // 7-speed DSG: quick, overlapping shifts.
      ratios: [3.56, 2.53, 1.68, 1.12, 0.89, 0.73, 0.61], reverse: 3.4, finalDrive: 3.88, shiftTime: 0.08,
      upshiftRpm: 6300, downshiftRpm: 2300, clutchCapacity: 560, efficiency: 0.9,
    },
    brakes: { front: 2200, rear: 1100, handbrake: 2000 },
    steeringLock: 33 * DEG,
    dragArea: 0.63,
    rollingResistance: 0.011,
    tyre: PERFORMANCE,
    stock: {
      ...LOOKS,
      rideHeightF: 0, rideHeightR: 0, camberF: -0.8, camberR: -1.3, offsetF: 49, offsetR: 49,
      rimDiameter: 18, rimWidthF: 7.5, rimWidthR: 7.5, tyreWidthF: 225, tyreWidthR: 225, tyreAspectF: 40, tyreAspectR: 40,
      springF: 30, springR: 27, damperF: 8, damperR: 7, arbF: 20, arbR: 12, toeF: 0.1, toeR: 0.2,
      diff: 'lsd', lsdPower: 0.4, lsdCoast: 0.1, lsdPreload: 20,
      wheelStyle: 'fivespoke', wheelColor: '#2b2d31', paint: '#1d4d7a', finish: 'metallic',
    },
  },
  liftback: {
    id: 'liftback',
    sound: { cylinders: 4, turbo: true, rasp: 0.25 },
    name: 'Family liftback 1.4T',
    blurb: 'Front-drive five-door, 150 hp turbo four, quick-shifting gearbox. Dimensions and performance of a 2018 Czech-built family liftback.',
    drive: 'front',
    mass: 1400,
    frontWeight: 0.61,
    wheelbase: 2.686,
    baseTrackFront: 1.549,
    baseTrackRear: 1.52,
    stockOffset: 0.046,
    cgHeight: 0.55,
    inertia: { pitch: 2300, yaw: 2450, roll: 520 },
    length: 4.67,
    width: 1.814,
    height: 1.461,
    suspension: SUSPENSION,
    engine: {
      torqueCurve: [[700, 130], [1500, 250], [3500, 250], [4500, 238], [5000, 220], [6000, 178], [6500, 150], [7000, 90]],
      idleRpm: 750, redlineRpm: 6200, limiterRpm: 6500, inertia: 0.15, frictionTorque: 14, frictionPerRpm: 0.005,
    },
    gearbox: {
      ratios: [3.77, 2.27, 1.53, 1.12, 0.89, 0.75], reverse: 3.6, finalDrive: 3.87, shiftTime: 0.1,
      upshiftRpm: 6000, downshiftRpm: 2100, clutchCapacity: 380, efficiency: 0.9,
    },
    brakes: { front: 1800, rear: 900, handbrake: 2000 },
    steeringLock: 33 * DEG,
    dragArea: 0.64,
    rollingResistance: 0.011,
    tyre: TOURING,
    stock: {
      ...LOOKS,
      rideHeightF: 0, rideHeightR: 0, camberF: -0.6, camberR: -1.2, offsetF: 46, offsetR: 46,
      rimDiameter: 16, rimWidthF: 6.5, rimWidthR: 6.5, tyreWidthF: 205, tyreWidthR: 205, tyreAspectF: 55, tyreAspectR: 55,
      springF: 24, springR: 22, damperF: 6, damperR: 5, arbF: 16, arbR: 8, toeF: 0.1, toeR: 0.2,
      diff: 'open', lsdPower: 0.25, lsdCoast: 0.1, lsdPreload: 20,
      wheelStyle: 'fivespoke', wheelColor: '#9fa4ab', paint: '#7e8b93',
    },
  },
  hothatch: {
    id: 'hothatch',
    sound: { cylinders: 4, turbo: true, rasp: 0.55 },
    name: 'Hot hatch 2.0T',
    blurb: 'Front-drive three-door hatch, 230 hp turbo four, front limited-slip diff. Dimensions and performance of a 2018 German hot hatch.',
    drive: 'front',
    mass: 1430,
    frontWeight: 0.61,
    wheelbase: 2.62,
    baseTrackFront: 1.538,
    baseTrackRear: 1.516,
    stockOffset: 0.049,
    cgHeight: 0.52,
    inertia: { pitch: 2050, yaw: 2200, roll: 500 },
    length: 4.268,
    width: 1.799,
    height: 1.442,
    suspension: SUSPENSION,
    engine: {
      torqueCurve: [[800, 180], [1500, 350], [4600, 350], [5000, 333], [6000, 272], [6500, 235], [7000, 150]],
      idleRpm: 800, redlineRpm: 6500, limiterRpm: 6800, inertia: 0.17, frictionTorque: 16, frictionPerRpm: 0.0052,
    },
    gearbox: {
      ratios: [3.36, 2.09, 1.47, 1.1, 0.89, 0.73], reverse: 3.4, finalDrive: 3.65, shiftTime: 0.14,
      upshiftRpm: 6300, downshiftRpm: 2400, clutchCapacity: 520, efficiency: 0.9,
    },
    brakes: { front: 2050, rear: 1000, handbrake: 2000 },
    steeringLock: 33 * DEG,
    dragArea: 0.7,
    rollingResistance: 0.012,
    tyre: PERFORMANCE,
    stock: {
      ...LOOKS,
      rideHeightF: 0, rideHeightR: 0, camberF: -0.9, camberR: -1.3, offsetF: 49, offsetR: 49,
      rimDiameter: 18, rimWidthF: 7.5, rimWidthR: 7.5, tyreWidthF: 225, tyreWidthR: 225, tyreAspectF: 40, tyreAspectR: 40,
      springF: 32, springR: 28, damperF: 8, damperR: 7, arbF: 22, arbR: 14, toeF: 0.1, toeR: 0.2,
      diff: 'lsd', lsdPower: 0.35, lsdCoast: 0.1, lsdPreload: 20,
      wheelStyle: 'fivespoke', wheelColor: '#2a2c30', paint: '#c8102e', finish: 'gloss',
    },
  },
  v6coupe: {
    id: 'v6coupe',
    sound: { cylinders: 6, turbo: false, rasp: 0.65 },
    name: 'V6 coupe 3.5',
    blurb: 'Rear-drive two-seater, 306 hp naturally aspirated V6, six-speed manual, viscous LSD. Dimensions and performance of a late-2000s Japanese V6 coupe.',
    drive: 'rear',
    mass: 1520,
    frontWeight: 0.53,
    wheelbase: 2.65,
    baseTrackFront: 1.54,
    baseTrackRear: 1.565,
    stockOffset: 0.033,
    cgHeight: 0.47,
    inertia: { pitch: 2000, yaw: 2250, roll: 460 },
    length: 4.315,
    width: 1.815,
    height: 1.315,
    suspension: SUSPENSION,
    engine: {
      torqueCurve: [[700, 230], [2000, 300], [3000, 325], [4800, 363], [5500, 360], [6800, 322], [7200, 305], [7500, 280], [7800, 200]],
      idleRpm: 700, redlineRpm: 7500, limiterRpm: 7600, inertia: 0.22, frictionTorque: 20, frictionPerRpm: 0.0058,
    },
    gearbox: {
      ratios: [3.794, 2.324, 1.624, 1.271, 1.0, 0.794], reverse: 3.446, finalDrive: 3.538, shiftTime: 0.16,
      upshiftRpm: 7200, downshiftRpm: 2700, clutchCapacity: 650, efficiency: 0.88,
    },
    brakes: { front: 2300, rear: 1500, handbrake: 2400 },
    steeringLock: 34 * DEG,
    dragArea: 0.59,
    rollingResistance: 0.012,
    tyre: PERFORMANCE,
    stock: {
      ...LOOKS,
      rideHeightF: 0, rideHeightR: 0, camberF: -1.0, camberR: -1.3, offsetF: 30, offsetR: 33,
      rimDiameter: 18, rimWidthF: 8, rimWidthR: 8.5, tyreWidthF: 225, tyreWidthR: 245, tyreAspectF: 45, tyreAspectR: 45,
      springF: 45, springR: 42, damperF: 9, damperR: 9, arbF: 26, arbR: 16, toeF: 0.05, toeR: 0.15,
      diff: 'lsd', lsdPower: 0.3, lsdCoast: 0.2, lsdPreload: 40,
      wheelStyle: 'fivespoke', wheelColor: '#b9bdc4', paint: '#d9a514', finish: 'metallic',
    },
  },
  kr20: {
    id: 'kr20',
    sound: { cylinders: 4, turbo: true, rasp: 0.7 },
    name: 'KR-20 coupe',
    blurb: 'The original invented coupe: front engine, rear drive, 270 hp turbo four.',
    drive: 'rear',
    mass: 1250,
    frontWeight: 0.52,
    wheelbase: 2.53,
    baseTrackFront: 1.48,
    baseTrackRear: 1.5,
    stockOffset: 0.035,
    cgHeight: 0.48,
    inertia: { pitch: 1750, yaw: 1950, roll: 430 },
    length: 4.35,
    width: 1.73,
    height: 1.29,
    suspension: SUSPENSION,
    engine: {
      // 2.0-litre turbo four, ~200 kW (270 hp).
      torqueCurve: [
        [800, 150], [1500, 200], [2500, 270], [3500, 345], [4500, 380],
        [5500, 375], [6500, 350], [7300, 320], [8000, 280], [8500, 220],
      ],
      idleRpm: 900, redlineRpm: 7800, limiterRpm: 8100, inertia: 0.2, frictionTorque: 18, frictionPerRpm: 0.0055,
    },
    gearbox: {
      ratios: [3.6, 2.2, 1.55, 1.2, 1.0, 0.83], reverse: 3.3, finalDrive: 4.1, shiftTime: 0.16,
      upshiftRpm: 7500, downshiftRpm: 2700, clutchCapacity: 620, efficiency: 0.88,
    },
    brakes: { front: 2100, rear: 1250, handbrake: 2600 },
    steeringLock: 34 * DEG,
    dragArea: 0.66,
    rollingResistance: 0.012,
    tyre: PERFORMANCE,
    stock: {
      ...LOOKS,
      rideHeightF: 0, rideHeightR: 0, camberF: -1.0, camberR: -1.2, offsetF: 35, offsetR: 35,
      rimDiameter: 17, rimWidthF: 8, rimWidthR: 8, tyreWidthF: 225, tyreWidthR: 225, tyreAspectF: 45, tyreAspectR: 45,
      springF: 28, springR: 26, damperF: 6, damperR: 6, arbF: 18, arbR: 10, toeF: 0.05, toeR: 0.15,
      diff: 'lsd', lsdPower: 0.25, lsdCoast: 0.1, lsdPreload: 30,
      wheelStyle: 'fivespoke', wheelColor: '#b9bdc4', paint: '#c8ccd2',
    },
  },
};

export const CAR_ORDER: CarId[] = ['octavia', 'liftback', 'hothatch', 'v6coupe', 'kr20'];

/** Tyre radius from a size like 225/45 R17. */
export function stockTyreRadius(car: CarSpec): number {
  return (car.stock.rimDiameter * 0.0254) / 2 + (car.stock.tyreWidthF / 1000) * (car.stock.tyreAspectF / 100);
}
