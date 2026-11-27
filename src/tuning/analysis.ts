import { AIR_DENSITY, DEG, GRAVITY } from '../physics/constants';
import type { AxleParams } from '../physics/params';
import { camberLatFactor, camberLongFactor, loadedMu } from '../physics/tyre';
import { deriveSetup, type AxleGeometry, type DerivedSetup } from './derive';
import type { Tune } from './tune';

/**
 * A quick steady-state estimate of the handling, computed from the SAME tyre
 * functions the simulation uses. It answers "what will this change do?"
 * before you drive.
 *
 * Steady cornering at lateral acceleration ay:
 *   total load transfer       ΔFz = m·ay·h / track            (h = CG height)
 *   split between the axles   by roll stiffness: Kφ = t²·(k/2 + k_arb)
 *   body roll                 φ = m·ay·h / (KφF + KφR)
 *   camber at the road        static + gain·bump − roll
 * Each axle can make Σ μ(Fz)·Fz·camberFactor. The axle that runs out first
 * decides the limit: front first = understeer, rear first = oversteer.
 *
 * Left out (the full simulation has them): toe, the diff, damping, bumps.
 */
export interface HandlingReport {
  setup: DerivedSetup;
  cgHeightMm: number;
  rideFreqF: number; // Hz
  rideFreqR: number;
  dampingRatioF: number;
  dampingRatioR: number;
  rollStiffnessFront: number; // share 0..1
  rollGradient: number; // degrees of roll per g
  maxLatG: number;
  limitedBy: 'front' | 'rear';
  balance: number; // >0 understeer tendency, <0 oversteer tendency (in g of spare grip)
  frontLimitG: number;
  rearLimitG: number;
  tractionGrip: number; // driven-axle longitudinal grip factor at rest (camber, stretch)
  brakingGrip: number; // average longitudinal factor
  wheelInertiaRear: number;
  speedPerGear: number[]; // km/h at redline
  downforceAt150: number; // N total
}

const g = GRAVITY;

function rollStiffness(a: AxleParams, track: number): number {
  return track * track * (a.springRate / 2 + a.arbRate);
}

function axleCapacity(a: AxleParams, load: number, transfer: number, roll: number, track: number): number {
  const p = a.tyre;
  const comp = (track / 2) * roll; // m of bump on the outside wheel
  const out = load + transfer;
  const inn = Math.max(0, load - transfer);
  const camberOut = a.camber + a.camberGain * comp;
  const camberIn = a.camber - a.camberGain * comp;
  // Lean into the force: outside wheel with negative camber leans the right way, roll undoes it.
  const leanOut = -camberOut - roll;
  const leanIn = camberIn - roll;
  // Camber thrust and toe are left out: they are small at the limit.
  return (
    loadedMu(p.muLat, out, p) * out * camberLatFactor(leanOut, p) +
    loadedMu(p.muLat, inn, p) * inn * camberLatFactor(leanIn, p)
  );
}

function limitG(setup: DerivedSetup, which: 'front' | 'rear' | 'both'): number {
  const P = setup.params;
  const f = P.front;
  const r = P.rear;
  const tF = setup.front.trackWidth;
  const tR = setup.rear.trackWidth;
  const KF = rollStiffness(f, tF);
  const KR = rollStiffness(r, tR);
  const h = setup.cgHeight;
  const m = P.mass;
  const CAR = setup.car;
  const loadF = (m * g * CAR.frontWeight) / 2;
  const loadR = (m * g * (1 - CAR.frontWeight)) / 2;
  const ok = (ay: number): boolean => {
    const moment = m * ay * g * h;
    const roll = moment / (KF + KR);
    const dF = (moment * (KF / (KF + KR))) / tF;
    const dR = (moment * (KR / (KF + KR))) / tR;
    const needF = m * ay * g * CAR.frontWeight;
    const needR = m * ay * g * (1 - CAR.frontWeight);
    const okF = axleCapacity(f, loadF, dF, roll, tF) >= needF;
    const okR = axleCapacity(r, loadR, dR, roll, tR) >= needR;
    return which === 'front' ? okF : which === 'rear' ? okR : okF && okR;
  };
  let lo = 0;
  let hi = 2.5;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

function rideFrequency(a: AxleParams, cornerMass: number): number {
  return Math.sqrt(a.springRate / cornerMass) / (2 * Math.PI);
}

export function analyse(tune: Tune): HandlingReport {
  const setup = deriveSetup(tune);
  const P = setup.params;
  const f = P.front;
  const r = P.rear;
  const CAR = setup.car;
  const mF = (P.mass * CAR.frontWeight) / 2;
  const mR = (P.mass * (1 - CAR.frontWeight)) / 2;
  const KF = rollStiffness(f, setup.front.trackWidth);
  const KR = rollStiffness(r, setup.rear.trackWidth);
  const frontLimitG = limitG(setup, 'front');
  const rearLimitG = limitG(setup, 'rear');
  const maxLatG = Math.min(frontLimitG, rearLimitG);
  const longFactor = (a: AxleParams): number => camberLongFactor(Math.abs(a.camber), a.tyre) * (a.tyre.muLong / CAR.tyre.muLong);
  const gearSpeeds = P.gearbox.ratios.map((ratio) => {
    const wheelOmega = (P.engine.redlineRpm / (60 / (2 * Math.PI))) / (ratio * P.gearbox.finalDrive);
    return wheelOmega * (f.driven ? f : r).tyre.radius * 3.6;
  });
  const v150 = 150 / 3.6;
  return {
    setup,
    cgHeightMm: setup.cgHeight * 1000,
    rideFreqF: rideFrequency(f, mF),
    rideFreqR: rideFrequency(r, mR),
    dampingRatioF: f.bumpDamping / (2 * Math.sqrt(f.springRate * mF)),
    dampingRatioR: r.bumpDamping / (2 * Math.sqrt(r.springRate * mR)),
    rollStiffnessFront: KF / (KF + KR),
    rollGradient: ((P.mass * g * setup.cgHeight) / (KF + KR)) / DEG,
    maxLatG,
    limitedBy: frontLimitG <= rearLimitG ? 'front' : 'rear',
    balance: rearLimitG - frontLimitG,
    frontLimitG,
    rearLimitG,
    tractionGrip: longFactor(f.driven ? f : r),
    brakingGrip: (longFactor(f) + longFactor(r)) / 2,
    wheelInertiaRear: (f.driven ? f : r).wheelInertia,
    speedPerGear: gearSpeeds,
    downforceAt150: 0.5 * AIR_DENSITY * v150 * v150 * (P.downforceFront + P.downforceRear),
  };
}

export type { AxleGeometry };
