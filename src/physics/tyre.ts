import { clamp } from './constants';

/**
 * Tyre model
 * ----------
 * A tyre makes force by being deformed ("slip"):
 *   - slip ratio κ  = (ω·R − vx) / |vx|  : wheel spins faster or slower than the road
 *   - slip angle α  = atan(vy / |vx|)    : wheel points one way, travels another
 *
 * Force rises with slip up to a peak, then falls off as the tread slides.
 * We use the shape of Pacejka's "Magic Formula" for that curve, normalised
 * so that slip/peakSlip = 1 gives the peak:
 *
 *     F(ρ) = D · sin(C · atan(B · ρ)),   B = tan(π / 2C)
 *
 *   D = peak force = μ(load) · load
 *   C = shape: sets how much grip is left once fully sliding (sin(C·π/2))
 *
 * Combined slip (braking while turning, or a drift with wheelspin) uses the
 * "normalised slip" trick: both slips are divided by their peak value, the
 * resulting vector length ρ drives one curve, and the force is split back
 * along the two directions. The tyre therefore lives inside an ellipse:
 * any grip spent on accelerating is not available for cornering.
 */
export interface TyreParams {
  radius: number; // m
  width: number; // m (display only)
  muLong: number; // peak friction coefficient at nominal load, driving/braking
  muLat: number; // peak friction coefficient at nominal load, cornering
  nominalLoad: number; // N
  /** Fraction of μ lost per +100 % load. This is why weight transfer costs grip. */
  loadSensitivity: number;
  peakSlipRatio: number; // κ at peak Fx
  peakSlipAngle: number; // rad, α at peak Fy
  shapeLong: number; // Magic Formula C
  shapeLat: number;
  /** Relaxation lengths: how far the tyre rolls before its slip builds up (m). */
  relaxLong: number;
  relaxLat: number;
  /** Camber thrust: a leaning tyre pushes towards its lean, like a motorbike. In tan(α) per rad. */
  camberThrust: number;
  /** Best lean into the cornering force (rad). A little negative camber on the outside wheel. */
  camberOptimum: number;
  /** Lateral grip lost per rad² away from the optimum lean. */
  camberLatLoss: number;
  /** Longitudinal grip lost per rad² of lean: a tilted tyre stands on its edge. */
  camberLongLoss: number;
}

export interface TyreForces {
  fx: number; // N, along the wheel heading
  fy: number; // N, along the wheel's right axis
  /** Combined slip divided by peak slip. Above 1 the tyre is past its peak (sliding). */
  slipNorm: number;
  /** Share of the available peak force in use, 0..1. */
  usage: number;
  maxFx: number;
  maxFy: number;
  latFactor: number;
  longFactor: number;
}

export function emptyTyreForces(): TyreForces {
  return { fx: 0, fy: 0, slipNorm: 0, usage: 0, maxFx: 0, maxFy: 0, latFactor: 1, longFactor: 1 };
}

/** Load sensitivity: the more a tyre is pressed down, the lower its friction coefficient. */
export function loadedMu(mu: number, load: number, p: TyreParams): number {
  const m = mu * (1 - p.loadSensitivity * (load / p.nominalLoad - 1));
  return clamp(m, mu * 0.55, mu * 1.3);
}

/** Normalised Magic Formula: equals 1 at ρ = 1, tends to sin(C·π/2) when sliding. */
export function magicShape(rho: number, C: number): number {
  const B = Math.tan(Math.PI / (2 * C));
  return Math.sin(C * Math.atan(B * rho));
}

/** Lateral grip factor from how far the tyre leans into the cornering force. */
export function camberLatFactor(leanIntoForce: number, p: TyreParams): number {
  const d = leanIntoForce - p.camberOptimum;
  return clamp(1 - p.camberLatLoss * d * d, 0.5, 1);
}

/** Longitudinal grip factor: braking and traction want the tyre flat on the road. */
export function camberLongFactor(lean: number, p: TyreParams): number {
  return clamp(1 - p.camberLongLoss * lean * lean, 0.55, 1);
}

/**
 * @param slipRatio   κ (from the relaxation state)
 * @param tanSlip     tan(α) (from the relaxation state); positive = sliding to the right
 * @param load        vertical load Fz in N
 * @param surfaceGrip 1 for asphalt, lower for kerbs and run-off
 * @param leanRight   sin of the wheel's lean towards its own right axis (camber at the road)
 */
export function tyreForce(
  slipRatio: number,
  tanSlip: number,
  load: number,
  surfaceGrip: number,
  leanRight: number,
  p: TyreParams,
  out: TyreForces,
): TyreForces {
  if (load <= 0) {
    out.fx = out.fy = out.slipNorm = out.usage = out.maxFx = out.maxFy = 0;
    out.latFactor = out.longFactor = 1;
    return out;
  }
  // Camber thrust is modelled as a small extra slip angle in the lean direction.
  const tanEff = tanSlip - p.camberThrust * leanRight;

  const sx = slipRatio / p.peakSlipRatio;
  const sy = tanEff / Math.tan(p.peakSlipAngle);
  const rho = Math.hypot(sx, sy);

  // Lateral force points opposite to the sideways slide. Leaning into it helps.
  const forceDir = tanEff > 0 ? -1 : 1;
  const latFactor = camberLatFactor(leanRight * forceDir, p);
  const longFactor = camberLongFactor(leanRight, p);

  const Dx = loadedMu(p.muLong, load, p) * load * surfaceGrip * longFactor;
  const Dy = loadedMu(p.muLat, load, p) * load * surfaceGrip * latFactor;

  out.maxFx = Dx;
  out.maxFy = Dy;
  out.latFactor = latFactor;
  out.longFactor = longFactor;
  out.slipNorm = rho;

  if (rho < 1e-9) {
    out.fx = out.fy = out.usage = 0;
    return out;
  }
  // Blend the curve shape by direction so pure braking and pure cornering keep their own C.
  const wx = (sx * sx) / (rho * rho);
  const C = p.shapeLong * wx + p.shapeLat * (1 - wx);
  const f = magicShape(rho, C);

  out.fx = (Dx * f * sx) / rho;
  out.fy = (-Dy * f * sy) / rho;
  out.usage = clamp(f, 0, 1);
  return out;
}
