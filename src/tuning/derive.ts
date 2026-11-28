import { Vector3 } from 'three';
import { clamp, DEG, GRAVITY } from '../physics/constants';
import type { AxleParams, VehicleParams } from '../physics/params';
import type { TyreParams } from '../physics/tyre';
import { CARS, stockTyreRadius, type CarSpec, type TyreCompound } from './carSpec';
import type { Tune } from './tune';

/**
 * Turns garage settings (mm, degrees, clicks, inches) into physics
 * parameters (m, rad, N/m, kg·m²). This file is where stance meets physics:
 * every visual setting that changes the geometry also changes the numbers
 * the simulation uses.
 */

/** Geometry for drawing the wheels and for the fitment readout. */
export interface AxleGeometry {
  trackWidth: number; // m, wheel centre to wheel centre
  rimRadius: number;
  rimWidth: number; // m
  tyreWidth: number; // m
  tyreRadius: number;
  aspect: number;
  offset: number; // m
  hubX: number; // m from the car centreline to the hub face
  stretch: number; // rim width / tyre width
  staticLength: number;
  bumpTravel: number; // m left before the bump stop
  fenderGap: number; // m between tyre top and arch (negative = tucked)
  fenderGapAtBump: number;
  pokeTop: number; // m the tyre sticks out past the fender at the top (negative = inside)
  pokeMid: number; // same, at hub height
  rubs: boolean;
  wheelMass: number;
}

export interface DerivedSetup {
  car: CarSpec;
  params: VehicleParams;
  front: AxleGeometry;
  rear: AxleGeometry;
  /** Strut mount height in the body frame (same both axles). */
  mountY: number;
  cgHeight: number;
}

/** Strut mount height above the CG, fixed by the body: stock wheel centre + static strut length − CG height. */
export function mountY(car: CarSpec): number {
  return stockTyreRadius(car) + car.suspension.staticLength - car.cgHeight;
}

/** Wheel-arch top in the body frame (relative to the CG): stock tyre top plus a 35 mm gap. */
export function archTopY(car: CarSpec): number {
  return 2 * stockTyreRadius(car) + 0.035 - car.cgHeight;
}

export function tyreRadius(rimInches: number, widthMm: number, aspect: number): number {
  return (rimInches * 0.0254) / 2 + (widthMm / 1000) * (aspect / 100);
}

/**
 * Tyre size → tyre behaviour.
 *  - Wider tyre: carries more load before load sensitivity bites (more grip).
 *  - Lower sidewall: stiffer, peaks at a smaller slip angle, responds faster.
 *  - Stretch (rim wider than the tyre likes): stiffer sidewall, but the
 *    contact patch shrinks and the shoulder rolls, so peak grip drops.
 *  - "Balloon" (tyre much wider than the rim): soft and vague.
 */
export function tyreParams(rimInches: number, rimWidthIn: number, widthMm: number, aspect: number, T: TyreCompound): TyreParams {
  const stretch = (rimWidthIn * 25.4) / widthMm;
  let mu = Math.pow(widthMm / 225, 0.08);
  let stiff = 1;
  if (stretch > 0.95) {
    const s = stretch - 0.95;
    mu *= 1 - 0.55 * s;
    stiff *= 1 + 0.9 * s;
  } else if (stretch < 0.78) {
    const s = 0.78 - stretch;
    mu *= 1 - 0.3 * s;
    stiff *= 1 - 1.2 * s;
  }
  const sidewall = aspect / 45;
  return {
    radius: tyreRadius(rimInches, widthMm, aspect),
    width: widthMm / 1000,
    muLong: T.muLong * mu,
    muLat: T.muLat * mu,
    nominalLoad: T.nominalLoad * (widthMm / 225),
    loadSensitivity: T.loadSensitivity,
    peakSlipRatio: (T.peakSlipRatio * Math.pow(sidewall, 0.25)) / Math.sqrt(stiff),
    peakSlipAngle: (T.peakSlipAngle * Math.pow(sidewall, 0.4)) / stiff,
    shapeLong: T.shapeLong,
    shapeLat: T.shapeLat,
    relaxLong: T.relaxLong,
    relaxLat: (T.relaxLat * Math.sqrt(sidewall)) / stiff,
    camberThrust: T.camberThrust,
    camberOptimum: T.camberOptimum,
    camberLatLoss: T.camberLatLoss,
    camberLongLoss: T.camberLongLoss,
  };
}

function wheelMassAndInertia(rimInches: number, rimWidthIn: number, widthMm: number, R: number): { mass: number; inertia: number } {
  const rimMass = 7 + (rimInches - 15) * 1.3 + (rimWidthIn - 6.5) * 0.7;
  const tyreMass = 8 + (widthMm - 185) * 0.03 + (rimInches - 15) * 0.3;
  const rimR = (rimInches * 0.0254) / 2;
  // Tyre mass sits between the bead and the tread; rim mass mostly near the barrel.
  const inertia = tyreMass * ((R * R + rimR * rimR) / 2) + rimMass * rimR * rimR * 0.55;
  return { mass: rimMass + tyreMass, inertia };
}

/** Damper clicks → N·s/m. Rebound is 1.6× bump, a common road ratio. */
export function damperRates(clicks: number): { bump: number; rebound: number } {
  const bump = 1000 + (clicks - 1) * 260;
  return { bump, rebound: bump * 1.6 };
}

/** Body-kit aero, as Cl·A (downforce) and extra Cd·A (drag), in m². */
const AERO = {
  lip: { none: 0, lip: 0.05, splitter: 0.12, aero: 0.17 },
  lipDrag: { none: 0, lip: 0, splitter: 0.01, aero: 0.02 },
  wing: { none: 0, lip: 0.04, ducktail: 0.08, roof: 0.06, gt: 0.3 },
  wingDrag: { none: 0, lip: 0.005, ducktail: 0.01, roof: 0.012, gt: 0.05 },
  // A flat floor with skirts and a diffuser adds a little at both ends.
  skirts: { none: 0, skirts: 0.02 },
  diffuser: { none: 0, diffuser: 0.07 },
} as const;

export function deriveSetup(t: Tune): DerivedSetup {
  const CAR = CARS[t.car];
  const S = CAR.suspension;
  const MOUNT_Y = mountY(CAR);
  const ARCH_TOP_Y = archTopY(CAR);
  const bodyHalfWidth = CAR.width / 2;
  const L = CAR.wheelbase;
  const a = (1 - CAR.frontWeight) * L; // CG to front axle
  const b = CAR.frontWeight * L; // CG to rear axle
  const staticLoad = {
    front: (CAR.mass * GRAVITY * CAR.frontWeight) / 2,
    rear: (CAR.mass * GRAVITY * (1 - CAR.frontWeight)) / 2,
  };

  const axle = (front: boolean): { params: AxleParams; geo: AxleGeometry } => {
    const rimW = front ? t.rimWidthF : t.rimWidthR;
    const tyreW = front ? t.tyreWidthF : t.tyreWidthR;
    const aspect = front ? t.tyreAspectF : t.tyreAspectR;
    const offset = (front ? t.offsetF : t.offsetR) / 1000;
    const ride = (front ? t.rideHeightF : t.rideHeightR) / 1000;
    const camber = (front ? t.camberF : t.camberR) * DEG;
    const k = (front ? t.springF : t.springR) * 1000;
    const driven = (CAR.drive === 'front') === front;
    const tyre = tyreParams(t.rimDiameter, rimW, tyreW, aspect, CAR.tyre);
    const R = tyre.radius;

    // Track width: a lower offset moves the wheel outwards from the hub.
    const baseTrack = front ? CAR.baseTrackFront : CAR.baseTrackRear;
    const hubX = baseTrack / 2 + CAR.stockOffset;
    const trackWidth = 2 * (hubX - offset);

    // Ride height: lowering on the perch shortens the static strut length,
    // which eats bump travel (the bump stop is fixed to the damper body).
    const staticLength = S.staticLength + ride;
    const minLength = S.staticLength - S.bumpTravel;
    const maxLength = S.staticLength + S.droopTravel;
    const load = front ? staticLoad.front : staticLoad.rear;
    const damp = damperRates(front ? t.damperF : t.damperR);
    const wm = wheelMassAndInertia(t.rimDiameter, rimW, tyreW, R);

    const params: AxleParams = {
      mountX: trackWidth / 2,
      mountY: MOUNT_Y,
      mountZ: front ? -a : b,
      springRate: k,
      freeLength: staticLength + load / k,
      staticLength,
      minLength,
      maxLength,
      bumpDamping: damp.bump,
      reboundDamping: damp.rebound,
      bumpStopRate: S.bumpStopRate,
      bumpStopProgressive: S.bumpStopProgressive,
      arbRate: (front ? t.arbF : t.arbR) * 1000,
      camber,
      toe: (front ? t.toeF : t.toeR) * DEG,
      camberGain: S.camberGain,
      tyre,
      wheelInertia: wm.inertia + (driven ? 0.25 : 0), // driven wheels drag the axle shafts too
      brakeTorque: front ? CAR.brakes.front : CAR.brakes.rear,
      driven,
    };

    const tyreWm = tyreW / 1000;
    const wheelTopLocal = MOUNT_Y - staticLength + R;
    const fenderGap = ARCH_TOP_Y - wheelTopLocal;
    const fenderGapAtBump = ARCH_TOP_Y - (MOUNT_Y - minLength + R);
    const pokeMid = trackWidth / 2 + tyreWm / 2 - bodyHalfWidth;
    const pokeTop = trackWidth / 2 + (tyreWm / 2) * Math.cos(camber) + R * Math.sin(camber) - bodyHalfWidth;
    const geo: AxleGeometry = {
      trackWidth,
      rimRadius: (t.rimDiameter * 0.0254) / 2,
      rimWidth: rimW * 0.0254,
      tyreWidth: tyreWm,
      tyreRadius: R,
      aspect,
      offset,
      hubX,
      stretch: (rimW * 25.4) / tyreW,
      staticLength,
      bumpTravel: staticLength - minLength,
      fenderGap,
      fenderGapAtBump,
      pokeTop,
      pokeMid,
      rubs: fenderGapAtBump < -0.02 || (fenderGapAtBump < 0.005 && pokeTop > -0.005),
      wheelMass: wm.mass,
    };
    return { params, geo };
  };

  const f = axle(true);
  const r = axle(false);

  const params: VehicleParams = {
    mass: CAR.mass,
    inertia: new Vector3(CAR.inertia.pitch, CAR.inertia.yaw, CAR.inertia.roll),
    front: f.params,
    rear: r.params,
    engine: CAR.engine,
    gearbox: CAR.gearbox,
    diff: { type: t.diff, preload: t.lsdPreload, powerLock: clamp(t.lsdPower, 0, 1), coastLock: clamp(t.lsdCoast, 0, 1) },
    handbrakeTorque: CAR.brakes.handbrake,
    steeringLock: CAR.steeringLock,
    dragArea: CAR.dragArea + AERO.lipDrag[t.lip] + AERO.wingDrag[t.wing],
    downforceFront: AERO.lip[t.lip] + AERO.skirts[t.skirts] / 2,
    downforceRear: AERO.wing[t.wing] + AERO.skirts[t.skirts] / 2 + AERO.diffuser[t.diffuser],
    rollingResistance: CAR.rollingResistance,
    halfLength: CAR.length / 2,
    halfWidth: Math.max(bodyHalfWidth, f.geo.trackWidth / 2 + f.geo.tyreWidth / 2, r.geo.trackWidth / 2 + r.geo.tyreWidth / 2),
  };

  const hf = f.geo.tyreRadius + f.geo.staticLength - MOUNT_Y;
  const hr = r.geo.tyreRadius + r.geo.staticLength - MOUNT_Y;
  return {
    car: CAR,
    params,
    front: f.geo,
    rear: r.geo,
    mountY: MOUNT_Y,
    cgHeight: hf * CAR.frontWeight + hr * (1 - CAR.frontWeight),
  };
}
