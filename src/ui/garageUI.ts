import type { RaceMode } from '../game/race';
import type { GarageView } from '../render/garageScene';
import { analyse, type HandlingReport } from '../tuning/analysis';
import { SECTIONS, type ControlDef } from '../tuning/controls';
import type { AxleGeometry } from '../tuning/derive';
import { CAR_ORDER, CARS, type CarId } from '../tuning/carSpec';
import { presetsFor, stockTune, type Tune } from '../tuning/tune';
import { el, fmt, signed } from './dom';

export interface GarageCallbacks {
  onChange(tune: Tune): void;
  onDrive(mode: RaceMode): void;
  onView(view: GarageView): void;
  onSpin(): boolean;
}

interface Metric {
  label: string;
  value(r: HandlingReport): number;
  format(v: number): string;
  unit: string;
  /** +1 if higher is better, −1 if lower is better, 0 if neither. */
  better: 0 | 1 | -1;
  digits: number;
  warn?(r: HandlingReport): boolean;
}

/** The numbers shown in the handling readout, and compared before/after each change. */
const METRICS: Metric[] = [
  { label: 'Max cornering grip', value: (r) => r.maxLatG, format: (v) => fmt(v, 2), unit: 'g', better: 1, digits: 2 },
  { label: 'Front axle limit', value: (r) => r.frontLimitG, format: (v) => fmt(v, 2), unit: 'g', better: 1, digits: 2 },
  { label: 'Rear axle limit', value: (r) => r.rearLimitG, format: (v) => fmt(v, 2), unit: 'g', better: 1, digits: 2 },
  { label: 'Traction grip', value: (r) => r.tractionGrip * 100, format: (v) => fmt(v, 0), unit: '%', better: 1, digits: 0 },
  { label: 'Braking grip', value: (r) => r.brakingGrip * 100, format: (v) => fmt(v, 0), unit: '%', better: 1, digits: 0 },
  { label: 'CG height', value: (r) => r.cgHeightMm, format: (v) => fmt(v, 0), unit: 'mm', better: -1, digits: 0 },
  { label: 'Body roll', value: (r) => r.rollGradient, format: (v) => fmt(v, 2), unit: '°/g', better: -1, digits: 2 },
  { label: 'Roll stiffness at front', value: (r) => r.rollStiffnessFront * 100, format: (v) => fmt(v, 0), unit: '%', better: 0, digits: 0 },
  { label: 'Ride frequency F', value: (r) => r.rideFreqF, format: (v) => fmt(v, 2), unit: 'Hz', better: 0, digits: 2 },
  { label: 'Ride frequency R', value: (r) => r.rideFreqR, format: (v) => fmt(v, 2), unit: 'Hz', better: 0, digits: 2 },
  { label: 'Damping ratio F', value: (r) => r.dampingRatioF, format: (v) => fmt(v, 2), unit: '', better: 0, digits: 2 },
  { label: 'Damping ratio R', value: (r) => r.dampingRatioR, format: (v) => fmt(v, 2), unit: '', better: 0, digits: 2 },
  {
    label: 'Bump travel F', value: (r) => r.setup.front.bumpTravel * 1000, format: (v) => fmt(v, 0), unit: 'mm', better: 1, digits: 0,
    warn: (r) => r.setup.front.bumpTravel < 0.03,
  },
  {
    label: 'Bump travel R', value: (r) => r.setup.rear.bumpTravel * 1000, format: (v) => fmt(v, 0), unit: 'mm', better: 1, digits: 0,
    warn: (r) => r.setup.rear.bumpTravel < 0.03,
  },
  { label: 'Track width F', value: (r) => r.setup.front.trackWidth * 1000, format: (v) => fmt(v, 0), unit: 'mm', better: 0, digits: 0 },
  { label: 'Track width R', value: (r) => r.setup.rear.trackWidth * 1000, format: (v) => fmt(v, 0), unit: 'mm', better: 0, digits: 0 },
  { label: 'Driven wheel inertia', value: (r) => r.wheelInertiaRear, format: (v) => fmt(v, 2), unit: 'kg·m²', better: -1, digits: 2 },
  { label: '2nd gear at redline', value: (r) => r.speedPerGear[1], format: (v) => fmt(v, 0), unit: 'km/h', better: 0, digits: 0 },
  { label: 'Downforce at 150 km/h', value: (r) => r.downforceAt150, format: (v) => fmt(v, 0), unit: 'N', better: 1, digits: 0 },
];

function fitment(g: AxleGeometry): string {
  const gap = g.fenderGap * 1000;
  const poke = g.pokeTop * 1000;
  const v = gap > 15 ? `${fmt(gap)} mm gap` : gap >= -5 ? 'flush' : `tucked ${fmt(-gap)} mm`;
  const h = poke > 8 ? `pokes ${fmt(poke)} mm` : poke >= -8 ? 'flush lip' : `${fmt(-poke)} mm inside`;
  return `${v} · ${h}`;
}

function tyreSize(t: Tune, front: boolean): string {
  const w = front ? t.tyreWidthF : t.tyreWidthR;
  const a = front ? t.tyreAspectF : t.tyreAspectR;
  const rw = front ? t.rimWidthF : t.rimWidthR;
  return `${w}/${a} R${t.rimDiameter} on ${rw.toFixed(1)}″`;
}

/**
 * Garage overlay: tuning controls on the left, the live handling readout on
 * the right. Every change re-runs the analysis and shows what moved.
 */
export class GarageUI {
  readonly root: HTMLElement;
  private tune: Tune;
  private report: HandlingReport;
  private stock: HandlingReport;
  private brandLine!: HTMLElement;
  private carButtons = new Map<CarId, HTMLButtonElement>();
  private activeSection = SECTIONS[0].id;
  private controlsBox!: HTMLElement;
  private readout!: HTMLElement;
  private changeCard!: HTMLElement;
  private tabs = new Map<string, HTMLButtonElement>();
  private presetLabel = 'Stock';
  private applyTimer = 0;

  constructor(parent: HTMLElement, tune: Tune, private readonly cb: GarageCallbacks) {
    this.tune = { ...tune };
    this.report = analyse(this.tune);
    this.stock = analyse(stockTune(this.tune.car));
    this.root = el('div.garage');
    parent.append(this.root);
    this.build();
    this.renderControls();
    this.renderReadout();
  }

  get currentTune(): Tune {
    return { ...this.tune };
  }

  /** Which car and setup drove a lap (shown with the ghost). */
  get label(): string {
    return `${CARS[this.tune.car].name}, ${this.presetLabel.toLowerCase()}`;
  }

  show(on: boolean): void {
    this.root.hidden = !on;
  }

  private build(): void {
    const carBar = el('div.preset-bar', { role: 'group', 'aria-label': 'Car' });
    for (const id of CAR_ORDER) {
      const b = el('button.chip', { type: 'button', title: CARS[id].blurb, 'aria-pressed': String(id === this.tune.car) }, CARS[id].name);
      b.addEventListener('click', () => this.selectCar(id));
      this.carButtons.set(id, b);
      carBar.append(b);
    }

    const presetBar = el('div.preset-bar', { role: 'group', 'aria-label': 'Presets' });
    for (const p of presetsFor(this.tune.car)) {
      const b = el('button.chip', { type: 'button', title: p.blurb }, p.label);
      b.addEventListener('click', () => {
        this.presetLabel = p.label;
        // Presets apply on top of the car currently on the turntable.
        const preset = presetsFor(this.tune.car).find((q) => q.id === p.id) ?? p;
        this.setTune({ ...preset.tune }, `Preset: ${p.label}`);
      });
      presetBar.append(b);
    }

    const viewBar = el('div.view-bar', { role: 'group', 'aria-label': 'Camera' });
    const views: [GarageView, string][] = [
      ['three-quarter', '¾'], ['front', 'Front'], ['side', 'Side'], ['rear', 'Rear'], ['wheel', 'Wheel'],
    ];
    for (const [v, label] of views) {
      const b = el('button.chip', { type: 'button' }, label);
      b.addEventListener('click', () => this.cb.onView(v));
      viewBar.append(b);
    }
    const spin = el('button.chip', { type: 'button', 'aria-pressed': 'true' }, 'Turntable');
    spin.addEventListener('click', () => spin.setAttribute('aria-pressed', String(this.cb.onSpin())));
    viewBar.append(spin);

    const top = el(
      'header.garage-top',
      {},
      el('div.brand', {}, el('strong', {}, 'Apex Lab'), (this.brandLine = el('span', {}, ''))),
      el(
        'div.top-groups',
        {},
        el('span.group-label', {}, 'Car'), carBar,
        el('span.group-label', {}, 'Presets'), presetBar,
        el('span.group-label', {}, 'View'), viewBar,
      ),
    );

    const tabBar = el('nav.tabs', { 'aria-label': 'Tuning sections' });
    for (const s of SECTIONS) {
      const b = el('button.tab', { type: 'button' }, s.title);
      b.addEventListener('click', () => {
        this.activeSection = s.id;
        this.renderControls();
      });
      this.tabs.set(s.id, b);
      tabBar.append(b);
    }
    this.controlsBox = el('div.controls');
    const left = el('section.panel.left', { 'aria-label': 'Tuning' }, tabBar, this.controlsBox);

    this.changeCard = el('div.change-card');
    this.readout = el('div.readout');
    const right = el(
      'section.panel.right',
      { 'aria-label': 'Handling readout' },
      el('h2', {}, 'Handling readout'),
      el('p.muted', {}, 'Steady-state estimate from the same tyre model the car uses. Δ is against stock.'),
      this.changeCard,
      this.readout,
    );

    const drive = el('div.drive-bar');
    const practice = el('button.primary', { type: 'button' }, 'Drive: practice');
    practice.addEventListener('click', () => this.cb.onDrive('practice'));
    const race = el('button.primary.alt', { type: 'button' }, 'Drive: 3-lap race');
    race.addEventListener('click', () => this.cb.onDrive('race'));
    const reset = el('button.ghost-btn', { type: 'button' }, 'Reset to stock');
    reset.addEventListener('click', () => {
      this.presetLabel = 'Stock';
      this.setTune(stockTune(this.tune.car), 'Reset to stock');
    });
    drive.append(reset, practice, race);

    this.root.append(top, left, right, drive);
    this.renderBrand();
  }

  private selectCar(id: CarId): void {
    this.presetLabel = 'Stock';
    this.stock = analyse(stockTune(id));
    for (const [cid, b] of this.carButtons) b.setAttribute('aria-pressed', String(cid === id));
    this.setTune(stockTune(id), `Car: ${CARS[id].name}`);
    this.renderBrand();
  }

  private renderBrand(): void {
    const c = CARS[this.tune.car];
    const peak = c.engine.torqueCurve.reduce((best, [rpm, nm]) => Math.max(best, (nm * rpm) / 9549), 0);
    this.brandLine.textContent = `tuning bay · ${c.name} · ${Math.round(peak * 1.341)} hp · ${c.mass} kg · ${c.drive}-wheel drive`;
    this.brandLine.title = c.blurb;
  }

  private setTune(t: Tune, what: string): void {
    const before = this.report;
    this.tune = t;
    this.report = analyse(t);
    this.renderControls();
    this.renderReadout();
    this.renderChange(what, before, this.report);
    this.cb.onChange({ ...t });
  }

  private renderControls(): void {
    for (const [id, b] of this.tabs) b.setAttribute('aria-current', String(id === this.activeSection));
    const section = SECTIONS.find((s) => s.id === this.activeSection) ?? SECTIONS[0];
    this.controlsBox.replaceChildren(...section.controls.map((c) => this.control(c)));
  }

  private control(c: ControlDef): HTMLElement {
    const id = `ctl-${String(c.key)}`;
    const t = this.tune as unknown as Record<string, number | string>;
    const value = el('output.value', { for: id });
    let input: HTMLInputElement | HTMLSelectElement;
    let swatchRow: HTMLElement | null = null;
    if (c.kind === 'range') {
      const v = t[c.key] as number;
      input = el('input', { id, type: 'range', min: c.min, max: c.max, step: c.step, value: v });
      const show = (x: number): void => {
        value.textContent = `${x.toFixed(c.step < 0.1 ? 2 : c.step < 1 ? 1 : 0)}${c.unit ? ` ${c.unit}` : ''}`;
      };
      show(v);
      input.addEventListener('input', () => {
        const x = Number(input.value);
        show(x);
        this.change(String(c.key), x, c.label, `${(t[c.key] as number).toFixed(c.step < 1 ? 1 : 0)} → ${x.toFixed(c.step < 1 ? 1 : 0)}${c.unit ? ` ${c.unit}` : ''}`);
      });
    } else if (c.kind === 'select') {
      input = el('select', { id }, ...c.options.map((o) => el('option', { value: o.value, selected: o.value === t[c.key] }, o.label)));
      input.addEventListener('change', () => {
        const label = c.options.find((o) => o.value === input.value)?.label ?? input.value;
        this.change(String(c.key), input.value, c.label, `→ ${label}`);
      });
    } else {
      input = el('input', { id, type: 'color', value: String(t[c.key]) });
      value.textContent = String(t[c.key]);
      input.addEventListener('input', () => {
        value.textContent = input.value;
        this.change(String(c.key), input.value, c.label, '', true);
      });
      if (c.swatches) {
        // One-click factory colours under the free colour picker.
        const picker = input;
        swatchRow = el('div.swatches', { role: 'group', 'aria-label': `${c.label} presets` });
        for (const [name, hex] of c.swatches) {
          const b = el('button.swatch', { type: 'button', title: name, 'aria-label': name, 'aria-pressed': String(hex.toLowerCase() === String(t[c.key]).toLowerCase()) });
          b.style.background = hex;
          b.addEventListener('click', () => {
            (picker as HTMLInputElement).value = hex;
            value.textContent = `${name}`;
            this.change(String(c.key), hex, c.label, '', true);
            for (const other of swatchRow?.querySelectorAll('button') ?? []) other.setAttribute('aria-pressed', String(other === b));
          });
          swatchRow.append(b);
        }
      }
    }
    const disabled = (c.key === 'lsdPower' || c.key === 'lsdCoast' || c.key === 'lsdPreload') && this.tune.diff !== 'lsd';
    if (disabled) input.disabled = true;
    return el(
      'div.control',
      { 'data-disabled': disabled },
      el('div.control-head', {}, el('label', { for: id }, c.label), value),
      input,
      swatchRow,
      el('p.hint', {}, c.hint),
    );
  }

  /** A slider moved: update the tune, re-analyse, and (debounced) rebuild the 3D car. */
  private change(key: string, v: number | string, label: string, detail: string, looksOnly = false): void {
    const before = this.report;
    (this.tune as unknown as Record<string, number | string>)[key] = v;
    this.presetLabel = 'Custom';
    this.report = analyse(this.tune);
    this.renderReadout();
    if (!looksOnly) this.renderChange(`${label} ${detail}`, before, this.report);
    if (key === 'diff') this.renderControls();
    window.clearTimeout(this.applyTimer);
    this.applyTimer = window.setTimeout(() => this.cb.onChange({ ...this.tune }), 60);
  }

  private renderChange(what: string, a: HandlingReport, b: HandlingReport): void {
    const rows: HTMLElement[] = [];
    for (const m of METRICS) {
      const va = m.value(a);
      const vb = m.value(b);
      const d = vb - va;
      if (Math.abs(d) < Math.pow(10, -m.digits) * 0.5) continue;
      rows.push(this.deltaRow(m, vb, d));
    }
    if (a.limitedBy !== b.limitedBy) rows.unshift(el('div.delta-line.note', {}, `Balance now: ${b.limitedBy === 'front' ? 'understeer (front lets go first)' : 'oversteer (rear lets go first)'}`));
    this.changeCard.replaceChildren(
      el('h3', {}, 'Last change'),
      el('p.what', {}, what),
      rows.length ? el('div.deltas', {}, ...rows.slice(0, 8)) : el('p.muted', {}, 'No change to the steady-state numbers (affects transient behaviour or looks).'),
    );
  }

  private deltaRow(m: Metric, v: number, d: number): HTMLElement {
    const good = m.better === 0 ? 'neutral' : Math.sign(d) === m.better ? 'good' : 'bad';
    return el(
      'div.delta-line',
      {},
      el('span', {}, m.label),
      el('span.num', {}, `${m.format(v)} ${m.unit}`),
      el(`span.num.${good}`, {}, `${d > 0 ? '▲' : '▼'} ${signed(d, m.digits)}`),
    );
  }

  private renderReadout(): void {
    const r = this.report;
    const s = this.stock;
    const balance = r.limitedBy === 'front' ? 'Understeer' : 'Oversteer';
    const balanceDetail = r.limitedBy === 'front' ? 'front lets go first' : 'rear lets go first';
    const rows = METRICS.map((m) => {
      const v = m.value(r);
      const d = v - m.value(s);
      const show = Math.abs(d) >= Math.pow(10, -m.digits) * 0.5;
      const good = m.better === 0 ? 'neutral' : Math.sign(d) === m.better ? 'good' : 'bad';
      return el(
        'tr',
        { 'data-warn': m.warn?.(r) ?? false },
        el('th', { scope: 'row' }, m.label),
        el('td.num', {}, `${m.format(v)} ${m.unit}`),
        el(`td.num.${good}`, {}, show ? signed(d, m.digits) : ''),
      );
    });
    const f = r.setup.front;
    const rr = r.setup.rear;
    const fit = el(
      'div.fitment',
      {},
      el('h3', {}, 'Fitment'),
      el('p', {}, el('b', {}, 'Front '), `${tyreSize(this.tune, true)} · stretch ${fmt(f.stretch, 2)} · ${fitment(f)}`),
      el('p', {}, el('b', {}, 'Rear '), `${tyreSize(this.tune, false)} · stretch ${fmt(rr.stretch, 2)} · ${fitment(rr)}`),
      f.rubs || rr.rubs ? el('p.warn', {}, '⚠ Tyre will touch the arch at full bump. Raise it, or use less tyre.') : null,
      f.bumpTravel < 0.03 || rr.bumpTravel < 0.03 ? el('p.warn', {}, '⚠ Under 30 mm of bump travel: expect to ride on the bump stops.') : null,
    );
    this.readout.replaceChildren(
      el(
        'div.balance',
        { 'data-side': r.limitedBy },
        el('span.big', {}, `${fmt(r.maxLatG, 2)} g`),
        el('span', {}, el('b', {}, balance), ` · ${balanceDetail} (front ${fmt(r.frontLimitG, 2)} g / rear ${fmt(r.rearLimitG, 2)} g)`),
      ),
      el('table.metrics', {}, el('thead', {}, el('tr', {}, el('th', {}, ''), el('th', {}, 'Now'), el('th', {}, 'Δ stock'))), el('tbody', {}, ...rows)),
      fit,
    );
  }
}
