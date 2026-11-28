import type { DiffType } from '../physics/drivetrain';
import { CARS, type CarId } from './carSpec';

/** Everything the garage can change. Units are the ones a tuner would use. */
export interface Tune {
  car: CarId;

  // Stance
  rideHeightF: number; // mm, coilover perch change from stock
  rideHeightR: number;
  camberF: number; // degrees, negative = top in
  camberR: number;
  offsetF: number; // mm (ET); lower pushes the wheel out
  offsetR: number;

  // Wheels and tyres
  rimDiameter: number; // inches
  rimWidthF: number; // inches
  rimWidthR: number;
  tyreWidthF: number; // mm
  tyreWidthR: number;
  tyreAspectF: number; // sidewall height, % of width
  tyreAspectR: number;

  // Suspension
  springF: number; // N/mm
  springR: number;
  damperF: number; // clicks 1..20
  damperR: number;
  arbF: number; // N/mm
  arbR: number;

  // Alignment
  toeF: number; // degrees, positive = toe-in
  toeR: number;

  // Drivetrain
  diff: DiffType;
  lsdPower: number; // 0..1
  lsdCoast: number; // 0..1
  lsdPreload: number; // N·m

  // Looks
  wheelStyle: WheelStyle;
  wheelColor: string;
  lip: 'none' | 'lip' | 'splitter' | 'aero';
  skirts: 'none' | 'skirts';
  diffuser: 'none' | 'diffuser';
  wing: 'none' | 'lip' | 'ducktail' | 'roof' | 'gt';
  paint: string;
  finish: Finish;
  roof: 'body' | 'black' | 'white' | 'vinyl';
  windowTint: number; // 0 = light factory tint … 1 = limo black
  livery: Livery;
  liveryColor: string;
  liveryColor2: string;
  underglow: 'off' | 'blue' | 'green' | 'pink' | 'white';
}

export type Finish = 'gloss' | 'metallic' | 'pearl' | 'satin' | 'matte' | 'chrome';
export type Livery = 'none' | 'stripes' | 'sideline' | 'hockey' | 'fade' | 'checker' | 'splash' | 'roundel';

export type WheelStyle = 'mesh' | 'fivespoke' | 'dish' | 'turbofan';
export type NumericKey = { [K in keyof Tune]: Tune[K] extends number ? K : never }[keyof Tune];

export const DEFAULT_CAR: CarId = 'hothatch';

/** Factory settings for a car. */
export function stockTune(car: CarId): Tune {
  return { car, ...CARS[car].stock };
}

/** The original KR-20 at factory settings (used by the physics tests). */
export const STOCK: Tune = stockTune('kr20');

export interface Preset {
  id: string;
  label: string;
  blurb: string;
  tune: Tune;
}

type Overrides = Partial<Omit<Tune, 'car'>>;

/** Presets change setup and looks; they apply on top of whichever car is chosen. */
const PRESET_OVERRIDES: { id: string; label: string; blurb: string; o: Overrides }[] = [
  { id: 'stock', label: 'Stock', blurb: 'Factory settings: soft, safe, a touch of understeer.', o: {} },
  {
    id: 'grip',
    label: 'Street grip',
    blurb: 'Lowered a little, wider tyres, stiffer springs, a few degrees of camber.',
    o: {
      rideHeightF: -25, rideHeightR: -20, camberF: -2.6, camberR: -1.8, offsetF: 30, offsetR: 30,
      rimDiameter: 18, rimWidthF: 9, rimWidthR: 9.5, tyreWidthF: 245, tyreWidthR: 255, tyreAspectF: 40, tyreAspectR: 40,
      springF: 70, springR: 60, damperF: 12, damperR: 11, arbF: 28, arbR: 15,
      toeF: 0, toeR: 0.2, diff: 'lsd', lsdPower: 0.45, lsdCoast: 0.3, lsdPreload: 60,
      wheelStyle: 'mesh', wheelColor: '#d4af5a', lip: 'lip',
    },
  },
  {
    id: 'drift',
    label: 'Drift',
    blurb: 'Welded diff, front camber for lock, rear camber near zero for traction. Best on a rear-drive car.',
    o: {
      rideHeightF: -30, rideHeightR: -25, camberF: -4.5, camberR: -0.5, offsetF: 22, offsetR: 20,
      rimDiameter: 18, rimWidthF: 9.5, rimWidthR: 10, tyreWidthF: 235, tyreWidthR: 245, tyreAspectF: 40, tyreAspectR: 40,
      springF: 90, springR: 70, damperF: 14, damperR: 12, arbF: 36, arbR: 12,
      toeF: -0.3, toeR: 0.2, diff: 'welded',
      wheelStyle: 'dish', wheelColor: '#202226', wing: 'ducktail', lip: 'splitter',
    },
  },
  {
    id: 'show',
    label: 'Show stance',
    blurb: 'Slammed, heavy camber, stretched tyres. Looks the part, drives on its bump stops.',
    o: {
      rideHeightF: -75, rideHeightR: -70, camberF: -9, camberR: -8, offsetF: 5, offsetR: 0,
      rimDiameter: 17, rimWidthF: 10, rimWidthR: 10.5, tyreWidthF: 205, tyreWidthR: 215, tyreAspectF: 40, tyreAspectR: 40,
      springF: 120, springR: 110, damperF: 16, damperR: 16, arbF: 20, arbR: 10, toeF: 0.3, toeR: 0.3,
      wheelStyle: 'dish', wheelColor: '#e6e6e6', lip: 'lip',
    },
  },
];

export function presetsFor(car: CarId): Preset[] {
  return PRESET_OVERRIDES.map(({ id, label, blurb, o }) => ({ id, label, blurb, tune: { ...stockTune(car), ...o } }));
}

/** KR-20 presets (used by the physics tests). */
export const PRESETS: Preset[] = presetsFor('kr20');
