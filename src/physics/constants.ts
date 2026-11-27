/**
 * The physics runs at a fixed rate, separate from the display frame rate.
 * 240 Hz keeps the stiff parts (tyre relaxation, wheel spin, bump stops)
 * stable with simple integrators. Try 120 to see where it starts to buzz.
 */
export const PHYSICS_HZ = 240;
export const DT = 1 / PHYSICS_HZ;

export const GRAVITY = 9.81; // m/s²
export const AIR_DENSITY = 1.225; // kg/m³
export const DEG = Math.PI / 180;
export const RAD_TO_RPM = 60 / (2 * Math.PI);

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
