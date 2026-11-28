import type { NumericKey, Tune } from './tune';
import { SWATCHES } from '../render/paintJob';

/** Garage controls: label, range, unit, and one line on what it does to the physics. */
export type ControlDef =
  | { kind: 'range'; key: NumericKey; label: string; min: number; max: number; step: number; unit: string; hint: string }
  | { kind: 'select'; key: keyof Tune; label: string; options: { value: string; label: string }[]; hint: string }
  | { kind: 'color'; key: keyof Tune; label: string; hint: string; swatches?: [string, string][] };

export interface Section {
  id: string;
  title: string;
  controls: ControlDef[];
}

const pair = (
  keyF: NumericKey,
  keyR: NumericKey,
  label: string,
  min: number,
  max: number,
  step: number,
  unit: string,
  hint: string,
): ControlDef[] => [
  { kind: 'range', key: keyF, label: `${label} · front`, min, max, step, unit, hint },
  { kind: 'range', key: keyR, label: `${label} · rear`, min, max, step, unit, hint },
];

export const SECTIONS: Section[] = [
  {
    id: 'stance',
    title: 'Stance',
    controls: [
      ...pair('rideHeightF', 'rideHeightR', 'Ride height', -90, 40, 5, 'mm',
        'Lower = lower CG, so less weight transfer and body roll. But it eats bump travel: hit the bump stops and the tyre loses load on every bump.'),
      ...pair('camberF', 'camberR', 'Camber', -12, 1, 0.1, '°',
        'A little negative camber keeps the loaded outside tyre flat when the body rolls (more cornering grip). Too much stands the tyre on its edge: less grip for braking and traction.'),
      ...pair('offsetF', 'offsetR', 'Wheel offset', -10, 50, 1, 'mm',
        'Lower offset pushes the wheel out: wider track, so less load transfer per g. Also changes fitment (poke vs tuck).'),
    ],
  },
  {
    id: 'wheels',
    title: 'Wheels & tyres',
    controls: [
      { kind: 'range', key: 'rimDiameter', label: 'Rim diameter', min: 15, max: 19, step: 1, unit: 'in',
        hint: 'Bigger rims are heavier (slower to spin up) and, with the same sidewall %, raise the car and lengthen the gearing.' },
      ...pair('rimWidthF', 'rimWidthR', 'Rim width', 6.5, 11, 0.5, 'in',
        'A rim much wider than the tyre stretches it: sharper response but a smaller contact patch.'),
      ...pair('tyreWidthF', 'tyreWidthR', 'Tyre width', 185, 285, 10, 'mm',
        'Wider tyres carry more load before load sensitivity bites, so more grip at both ends.'),
      ...pair('tyreAspectF', 'tyreAspectR', 'Sidewall', 30, 55, 5, '%',
        'Lower sidewall = stiffer tyre that peaks at a smaller slip angle: quick, but less warning before it lets go.'),
    ],
  },
  {
    id: 'suspension',
    title: 'Suspension',
    controls: [
      ...pair('springF', 'springR', 'Spring rate', 15, 150, 1, 'N/mm',
        'Stiffer springs: less roll and pitch, and less travel used. The stiffer end of the car takes more of the load transfer and loses grip first.'),
      ...pair('damperF', 'damperR', 'Damper', 1, 20, 1, 'clicks',
        'Controls how fast the body moves on its springs. Too soft wallows, too stiff skips over bumps.'),
      ...pair('arbF', 'arbR', 'Anti-roll bar', 0, 60, 1, 'N/mm',
        'Adds roll stiffness without stiffening single-wheel bumps. Stiffer front = more understeer; stiffer rear = more oversteer.'),
    ],
  },
  {
    id: 'alignment',
    title: 'Alignment',
    controls: [
      ...pair('toeF', 'toeR', 'Toe', -1, 1, 0.05, '°',
        'Toe-in (+) makes the wheels fight each other slightly: stable but more drag. Front toe-out sharpens turn-in; rear toe-out makes the car nervous.'),
    ],
  },
  {
    id: 'drivetrain',
    title: 'Drivetrain',
    controls: [
      {
        kind: 'select', key: 'diff', label: 'Differential',
        options: [
          { value: 'open', label: 'Open' },
          { value: 'lsd', label: 'Limited slip (clutch type)' },
          { value: 'welded', label: 'Welded (locked)' },
        ],
        hint: 'Open lets the unloaded inside wheel spin away. LSD locks in proportion to drive torque. Welded drives both rear wheels together: easy to slide, pushes in tight turns.',
      },
      { kind: 'range', key: 'lsdPower', label: 'LSD lock · on power', min: 0, max: 1, step: 0.05, unit: '',
        hint: 'Share of drive torque available to lock the rear wheels together under throttle.' },
      { kind: 'range', key: 'lsdCoast', label: 'LSD lock · off power', min: 0, max: 1, step: 0.05, unit: '',
        hint: 'Locking when the engine is braking. Higher = more stable on entry, less willing to turn.' },
      { kind: 'range', key: 'lsdPreload', label: 'LSD preload', min: 0, max: 200, step: 5, unit: 'N·m',
        hint: 'Locking torque that is always there, even with no throttle.' },
    ],
  },
  {
    id: 'paint',
    title: 'Paint & vinyl',
    controls: [
      { kind: 'color', key: 'paint', label: 'Paint colour', hint: 'Pick a factory colour or any colour you like.', swatches: SWATCHES },
      {
        kind: 'select', key: 'finish', label: 'Finish',
        options: [
          { value: 'gloss', label: 'Gloss' },
          { value: 'metallic', label: 'Metallic' },
          { value: 'pearl', label: 'Pearl (colour shift)' },
          { value: 'satin', label: 'Satin' },
          { value: 'matte', label: 'Matte' },
          { value: 'chrome', label: 'Chrome wrap' },
        ],
        hint: 'How the paint reflects light.',
      },
      {
        kind: 'select', key: 'roof', label: 'Roof',
        options: [
          { value: 'body', label: 'Body colour' },
          { value: 'black', label: 'Black (two-tone)' },
          { value: 'white', label: 'White (two-tone)' },
          { value: 'vinyl', label: 'Vinyl colour 1' },
        ],
        hint: 'A contrasting roof, as on many sporty trims.',
      },
      {
        kind: 'select', key: 'livery', label: 'Vinyl',
        options: [
          { value: 'none', label: 'None' },
          { value: 'stripes', label: 'Twin racing stripes' },
          { value: 'sideline', label: 'Side line' },
          { value: 'hockey', label: 'Hockey stick' },
          { value: 'fade', label: 'Fade with slashes' },
          { value: 'checker', label: 'Chequered flag' },
          { value: 'splash', label: 'Paint splash' },
          { value: 'roundel', label: 'Race number' },
        ],
        hint: 'Graphics wrapped onto the body from the side and from above.',
      },
      { kind: 'color', key: 'liveryColor', label: 'Vinyl colour 1', hint: 'Main vinyl colour.', swatches: SWATCHES },
      { kind: 'color', key: 'liveryColor2', label: 'Vinyl colour 2', hint: 'Outlines and accents.', swatches: SWATCHES },
      { kind: 'range', key: 'windowTint', label: 'Window tint', min: 0, max: 1, step: 0.05, unit: '',
        hint: 'From a light factory tint to limo black.' },
    ],
  },
  {
    id: 'kit',
    title: 'Body kit',
    controls: [
      {
        kind: 'select', key: 'lip', label: 'Front bumper',
        options: [
          { value: 'none', label: 'Stock' },
          { value: 'lip', label: 'Lip' },
          { value: 'splitter', label: 'Splitter' },
          { value: 'aero', label: 'Splitter + canards' },
        ],
        hint: 'Front downforce, so more front grip at speed (and a bit more drag).',
      },
      {
        kind: 'select', key: 'skirts', label: 'Side skirts',
        options: [
          { value: 'none', label: 'Stock' },
          { value: 'skirts', label: 'Side skirts' },
        ],
        hint: 'Seal the floor a little: a small downforce gain at both ends.',
      },
      {
        kind: 'select', key: 'diffuser', label: 'Rear diffuser',
        options: [
          { value: 'none', label: 'Stock' },
          { value: 'diffuser', label: 'Diffuser' },
        ],
        hint: 'Rear downforce from the floor, with almost no drag.',
      },
      {
        kind: 'select', key: 'wing', label: 'Rear spoiler',
        options: [
          { value: 'none', label: 'None' },
          { value: 'lip', label: 'Lip spoiler' },
          { value: 'ducktail', label: 'Ducktail' },
          { value: 'roof', label: 'Roof spoiler' },
          { value: 'gt', label: 'GT wing' },
        ],
        hint: 'Rear downforce grows with speed squared: more rear grip in fast corners, more drag on the straight.',
      },
      {
        kind: 'select', key: 'underglow', label: 'Underglow',
        options: [
          { value: 'off', label: 'Off' },
          { value: 'blue', label: 'Blue' },
          { value: 'green', label: 'Green' },
          { value: 'pink', label: 'Pink' },
          { value: 'white', label: 'White' },
        ],
        hint: 'Looks only.',
      },
    ],
  },
  {
    id: 'looks',
    title: 'Wheels look',
    controls: [
      {
        kind: 'select', key: 'wheelStyle', label: 'Wheel style',
        options: [
          { value: 'fivespoke', label: 'Five-spoke' },
          { value: 'mesh', label: 'Mesh' },
          { value: 'dish', label: 'Deep dish' },
          { value: 'turbofan', label: 'Turbofan' },
        ],
        hint: 'Looks only. Deep dish shows the lip that a low offset and a wide rim create.',
      },
      { kind: 'color', key: 'wheelColor', label: 'Wheel colour', hint: 'Looks only.', swatches: [['Silver', '#b9bdc4'], ['Gunmetal', '#4a4d52'], ['Black', '#1c1d20'], ['Gold', '#d4af5a'], ['Bronze', '#8a6a3a'], ['White', '#eeeeea']] },
    ],
  },
];
