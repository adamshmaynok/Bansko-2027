import type { DiffType } from '../physics/drivetrain';

/** Everything the garage can change. Units are the ones a tuner would use. */
export interface Tune {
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
  lip: 'none' | 'lip' | 'splitter';
  wing: 'none' | 'ducktail' | 'gt';
  paint: string;
  finish: 'gloss' | 'metallic' | 'matte';
  livery: 'none' | 'stripes' | 'sideline' | 'roundel';
  liveryColor: string;
}

export type WheelStyle = 'mesh' | 'fivespoke' | 'dish' | 'turbofan';
export type NumericKey = { [K in keyof Tune]: Tune[K] extends number ? K : never }[keyof Tune];

export const STOCK: Tune = {
  rideHeightF: 0, rideHeightR: 0,
  camberF: -1.0, camberR: -1.2,
  offsetF: 35, offsetR: 35,
  rimDiameter: 17, rimWidthF: 8, rimWidthR: 8,
  tyreWidthF: 225, tyreWidthR: 225, tyreAspectF: 45, tyreAspectR: 45,
  springF: 28, springR: 26, damperF: 6, damperR: 6, arbF: 18, arbR: 10,
  toeF: 0.05, toeR: 0.15,
  diff: 'lsd', lsdPower: 0.25, lsdCoast: 0.1, lsdPreload: 30,
  wheelStyle: 'fivespoke', wheelColor: '#b9bdc4',
  lip: 'none', wing: 'none',
  paint: '#c8ccd2', finish: 'metallic',
  livery: 'none', liveryColor: '#1d1f24',
};

export interface Preset {
  id: string;
  label: string;
  blurb: string;
  tune: Tune;
}

export const PRESETS: Preset[] = [
  { id: 'stock', label: 'Stock', blurb: 'Factory settings: soft, safe, a touch of understeer.', tune: STOCK },
  {
    id: 'grip',
    label: 'Street grip',
    blurb: 'Lowered a little, wider tyres, stiffer springs, a few degrees of camber.',
    tune: {
      ...STOCK,
      rideHeightF: -25, rideHeightR: -20, camberF: -2.6, camberR: -1.8, offsetF: 30, offsetR: 30,
      rimDiameter: 18, rimWidthF: 9, rimWidthR: 9.5, tyreWidthF: 245, tyreWidthR: 255, tyreAspectF: 40, tyreAspectR: 40,
      springF: 70, springR: 60, damperF: 12, damperR: 11, arbF: 28, arbR: 15,
      toeF: 0, toeR: 0.2, lsdPower: 0.45, lsdCoast: 0.3, lsdPreload: 60,
      wheelStyle: 'mesh', wheelColor: '#d4af5a', lip: 'lip', paint: '#1f4fa8', finish: 'metallic',
      livery: 'stripes', liveryColor: '#f2f2f2',
    },
  },
  {
    id: 'drift',
    label: 'Drift',
    blurb: 'Welded diff, front camber for lock, rear camber near zero for traction.',
    tune: {
      ...STOCK,
      rideHeightF: -30, rideHeightR: -25, camberF: -4.5, camberR: -0.5, offsetF: 22, offsetR: 20,
      rimDiameter: 18, rimWidthF: 9.5, rimWidthR: 10, tyreWidthF: 235, tyreWidthR: 245, tyreAspectF: 40, tyreAspectR: 40,
      springF: 90, springR: 70, damperF: 14, damperR: 12, arbF: 36, arbR: 12,
      toeF: -0.3, toeR: 0.2, diff: 'welded',
      wheelStyle: 'dish', wheelColor: '#202226', wing: 'ducktail', lip: 'splitter',
      paint: '#e8e4da', finish: 'gloss', livery: 'sideline', liveryColor: '#d8402a',
    },
  },
  {
    id: 'show',
    label: 'Show stance',
    blurb: 'Slammed, heavy camber, stretched tyres. Looks the part, drives on its bump stops.',
    tune: {
      ...STOCK,
      rideHeightF: -75, rideHeightR: -70, camberF: -9, camberR: -8, offsetF: 5, offsetR: 0,
      rimDiameter: 17, rimWidthF: 10, rimWidthR: 10.5, tyreWidthF: 205, tyreWidthR: 215, tyreAspectF: 40, tyreAspectR: 40,
      springF: 120, springR: 110, damperF: 16, damperR: 16, arbF: 20, arbR: 10, toeF: 0.3, toeR: 0.3,
      wheelStyle: 'dish', wheelColor: '#e6e6e6', lip: 'lip',
      paint: '#7a3fbf', finish: 'gloss', livery: 'roundel', liveryColor: '#f4f4f4',
    },
  },
];
