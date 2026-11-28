import {
  ACESFilmicToneMapping,
  PMREMGenerator,
  Quaternion,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Scene,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DriverAids } from './game/driverAids';
import { Input } from './game/input';
import { LapTimer, type RaceMode } from './game/race';
import { DT } from './physics/constants';
import { Vehicle } from './physics/vehicle';
import { CameraRig } from './render/cameraRig';
import { CarModel } from './render/carModel';
import { GarageScene } from './render/garageScene';
import { buildDayTown, type DayWorld } from './render/dayTown';
import { MODELS } from './render/carModels';
import { CarAudio } from './audio/carAudio';
import { MAALOT, MAALOT_ATTRIBUTION, MAALOT_NAMES, MAALOT_TOWN, maalotTerrain } from './track/maalotTrack';
import { Track, type TrackLocation } from './track/track';
import { deriveSetup } from './tuning/derive';
import { CARS } from './tuning/carSpec';
import { DEFAULT_CAR, stockTune, type Tune } from './tuning/tune';
import { el } from './ui/dom';
import { GarageUI } from './ui/garageUI';
import { Hud } from './ui/hud';
import { Telemetry } from './ui/telemetry';

const STORAGE_KEY = 'apex-lab-tune-v2';

function loadTune(): Tune {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<Tune>;
      const car = saved.car && saved.car in CARS ? saved.car : DEFAULT_CAR;
      return { ...stockTune(car), ...saved, car };
    }
  } catch {
    /* storage blocked: use stock */
  }
  return stockTune(DEFAULT_CAR);
}

function saveTune(t: Tune): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(t));
  } catch {
    /* ignore */
  }
}

/**
 * The app has two modes: the garage (tune) and the track (drive).
 *
 * Game loop: the display runs at whatever rate the browser gives us, while
 * the physics advances in fixed DT steps from an accumulator. The car is
 * drawn interpolated between the last two physics states, so motion stays
 * smooth at any frame rate without changing the simulation.
 */
class App {
  private renderer: WebGLRenderer;
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private bloom: UnrealBloomPass;
  private input = new Input(window);
  private aids = new DriverAids();
  private mode: 'garage' | 'drive' = 'garage';
  private paused = false;
  private tune: Tune;

  // Garage
  private garage: GarageScene;
  private garageUI: GarageUI;

  // Track
  private track = new Track(MAALOT);
  private trackScene: Scene;
  private town: DayWorld;
  private credit!: HTMLElement;
  private audio = new CarAudio();
  private rig: CameraRig;
  private car: CarModel;
  private ghostCar: CarModel;
  private vehicle: Vehicle;
  private timer: LapTimer;
  private hud: Hud;
  private telemetry: Telemetry;
  private pauseMenu: HTMLElement;
  private raceMode: RaceMode = 'practice';
  private accumulator = 0;
  private loc: TrackLocation = { index: 0, s: 0, lateral: 0 };
  private prevPos = new Vector3();
  private prevRot = new Quaternion();
  private drawPos = new Vector3();
  private drawRot = new Quaternion();
  private hudClock = 0;
  private last = performance.now();

  constructor(root: HTMLElement) {
    this.tune = loadTune();
    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9;
    root.append(this.renderer.domElement);

    // Reflections: one small studio environment map, dimmed at night.
    const pmrem = new PMREMGenerator(this.renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

    this.garage = new GarageScene(this.renderer.domElement, this.tune);
    this.garage.scene.environment = env;
    this.garage.scene.environmentIntensity = 0.45;

    // Ma'alot by day: sun, sky, real terrain and buildings. Car paint and glass
    // reflect the actual sky through an environment map made from it.
    this.town = buildDayTown(this.renderer, this.track, maalotTerrain(this.track), MAALOT_TOWN, MAALOT_NAMES);
    this.trackScene = this.town.scene;
    this.trackScene.environment = pmrem.fromScene(this.town.skyScene, 0).texture;
    this.trackScene.environmentIntensity = 0.9;
    this.rig = new CameraRig(1);
    this.car = new CarModel(this.tune);
    this.ghostCar = new CarModel(this.tune, { ghost: true });
    this.ghostCar.root.visible = false;
    this.trackScene.add(this.car.root, this.car.shadowMesh, this.ghostCar.root);
    this.vehicle = new Vehicle(deriveSetup(this.tune).params);
    this.timer = new LapTimer(this.track);

    this.renderPass = new RenderPass(this.garage.scene, this.garage.camera);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(this.renderPass);
    this.bloom = new UnrealBloomPass(new Vector2(512, 512), 0.75, 0.55, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    // UI
    const ui = el('div.ui');
    root.append(ui);
    this.garageUI = new GarageUI(ui, this.tune, {
      onChange: (t) => {
        this.tune = t;
        this.updateCredit();
        saveTune(t);
        this.garage.apply(t);
      },
      onDrive: (m) => this.drive(m),
      onView: (v) => this.garage.setView(v),
      onSpin: () => this.garage.toggleSpin(),
    });
    this.hud = new Hud(ui, this.track.name);
    this.telemetry = new Telemetry(ui);
    this.pauseMenu = this.buildPauseMenu();
    // The map data licence (ODbL) asks for visible credit.
    this.credit = el('div.attribution', {}, MAALOT_ATTRIBUTION);
    ui.append(this.pauseMenu, this.credit);
    this.updateCredit();
    this.setMode('garage');

    window.addEventListener('resize', () => this.resize());
    this.resize();
    requestAnimationFrame(this.frame);
  }

  private buildPauseMenu(): HTMLElement {
    const resume = el('button.primary', { type: 'button' }, 'Resume');
    resume.addEventListener('click', () => this.setPaused(false));
    const restart = el('button.ghost-btn', { type: 'button' }, 'Restart');
    restart.addEventListener('click', () => {
      this.setPaused(false);
      this.drive(this.raceMode);
    });
    const garage = el('button.ghost-btn', { type: 'button' }, 'Back to the garage');
    garage.addEventListener('click', () => {
      this.setPaused(false);
      this.setMode('garage');
    });
    const menu = el('div.overlay', { hidden: true }, el('div.menu', { role: 'dialog', 'aria-label': 'Paused' }, el('h2', {}, 'Paused'), resume, restart, garage));
    return menu;
  }

  private setPaused(p: boolean): void {
    this.paused = p;
    this.pauseMenu.hidden = !p;
    if (p) this.audio.suspend();
    else if (this.mode === 'drive') this.audio.start();
    if (p) (this.pauseMenu.querySelector('button') as HTMLButtonElement | null)?.focus();
  }

  private setMode(mode: 'garage' | 'drive'): void {
    this.mode = mode;
    const g = mode === 'garage';
    this.garageUI.show(g);
    this.hud.show(!g);
    this.telemetry.show(!g && this.telemetry.visible);
    this.garage.controls.enabled = g;
    if (g) this.audio.suspend();
    else this.audio.start(); // called from the Drive click: browsers only allow sound after a user gesture
    if (g) {
      this.renderPass.scene = this.garage.scene;
      this.renderer.toneMappingExposure = 0.9;
      this.renderPass.camera = this.garage.camera;
      this.bloom.strength = 0.25;
      this.bloom.threshold = 0.95;
    } else {
      this.renderPass.scene = this.trackScene;
      this.renderer.toneMappingExposure = 0.62; // bright sky: expose for daylight
      this.renderPass.camera = this.rig.camera;
      this.bloom.strength = 0.12;
      this.bloom.threshold = 0.97;
    }
    this.resize();
  }

  /** Leave the garage: build the car from the current tune and put it on the grid. */
  private drive(mode: RaceMode): void {
    this.raceMode = mode;
    this.tune = this.garageUI.currentTune;
    this.car.rebuild(this.tune);
    this.ghostCar.rebuild(this.tune);
    const automatic = this.vehicle.drivetrain.automatic;
    this.vehicle = new Vehicle(deriveSetup(this.tune).params);
    this.vehicle.drivetrain.automatic = automatic;
    this.audio.setVoice(CARS[this.tune.car].sound);
    const startS = mode === 'race' ? 4 : this.track.length - 70;
    this.placeCar(startS);
    this.timer.start(mode, startS, this.garageUI.label);
    this.aids.reset();
    this.accumulator = 0;
    this.setMode('drive');
    (document.activeElement as HTMLElement | null)?.blur();
  }

  private placeCar(s: number): void {
    const p = this.track.point(s, mode0(this.raceMode), new Vector3());
    this.vehicle.reset(p.x, p.y, p.z, this.track.yawAt(s));
    this.prevPos.copy(this.vehicle.body.position);
    this.prevRot.copy(this.vehicle.body.orientation);
    this.track.locate(p.x, p.z, this.loc);
    this.rig.cut();
  }

  /** Put the car back on the road, facing the right way, where it is now. */
  private resetCar(): void {
    const b = this.vehicle.body.position;
    this.track.locate(b.x, b.z, this.loc);
    const p = this.track.point(this.loc.s, 0, new Vector3());
    this.vehicle.reset(p.x, p.y, p.z, this.track.yawAt(this.loc.s));
    this.prevPos.copy(this.vehicle.body.position);
    this.prevRot.copy(this.vehicle.body.orientation);
    this.rig.cut();
  }

  private handleActions(): void {
    for (const a of this.input.takeActions()) {
      if (this.mode !== 'drive') continue;
      if (a === 'pause') {
        this.setPaused(!this.paused);
        continue;
      }
      if (this.paused) continue;
      const d = this.vehicle.drivetrain;
      switch (a) {
        case 'shiftUp':
          if (!d.automatic) d.shift(1);
          break;
        case 'shiftDown':
          if (!d.automatic) d.shift(-1);
          break;
        case 'gearboxMode':
          d.automatic = !d.automatic;
          break;
        case 'camera':
          this.rig.next();
          break;
        case 'reset':
          this.resetCar();
          break;
        case 'telemetry':
          this.telemetry.show(!this.telemetry.visible);
          break;
        case 'steeringHelp':
          this.aids.steeringHelp = !this.aids.steeringHelp;
          break;
        case 'tractionControl':
          this.aids.tractionControl = !this.aids.tractionControl;
          break;
        case 'mute':
          this.audio.toggleMute();
          break;
        case 'garage':
          this.setMode('garage');
          break;
      }
    }
  }

  private frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const dt = Math.min(0.5, (now - this.last) / 1000);
    this.last = now;
    this.handleActions();

    if (this.mode === 'garage') {
      this.garage.update(dt);
      this.garage.car.syncPaint();
    } else {
      if (!this.paused) this.simulate(dt);
      this.drawTrack(dt);
    }
    this.composer.render(dt);
  };

  /** Fixed-step physics from an accumulator. */
  private simulate(dt: number): void {
    const v = this.vehicle;
    this.accumulator += dt;
    // A step costs ~0.1 ms, so we can afford to catch up even at very low
    // frame rates; only a long stall (tab asleep) drops the backlog.
    let steps = 0;
    while (this.accumulator >= DT && steps < 150) {
      this.prevPos.copy(v.body.position);
      this.prevRot.copy(v.body.orientation);
      this.aids.apply(DT, this.input.read(), v);
      v.step(DT, this.track);
      this.track.locate(v.body.position.x, v.body.position.z, this.loc);
      this.aids.hold = this.timer.update(DT, this.loc.s, v.body.position, v.body.orientation);
      this.accumulator -= DT;
      steps++;
    }
    if (steps >= 150) this.accumulator = 0; // tab was asleep: drop the backlog
  }

  private drawTrack(dt: number): void {
    const v = this.vehicle;
    const alpha = this.accumulator / DT;
    this.drawPos.lerpVectors(this.prevPos, v.body.position, alpha);
    this.drawRot.slerpQuaternions(this.prevRot, v.body.orientation, alpha);
    this.car.setPose(this.drawPos, this.drawRot);
    this.car.syncPaint();
    this.car.updateWheels(v);
    this.car.setBrakeLights(v.controls.brake > 0.1);
    this.car.placeShadow(this.track.heightAt(this.loc.s, this.loc.lateral));
    this.ghostCar.root.visible = this.timer.ghostPose(this.ghostCar.root.position, this.ghostCar.root.quaternion);
    if (this.ghostCar.root.visible) this.ghostCar.updateWheels(v);
    this.rig.update(dt, this.drawPos, this.drawRot, v.body.velocity);
    this.town.follow(this.drawPos);
    this.audio.update(v, dt);

    this.hudClock -= dt;
    if (this.hudClock <= 0) {
      this.hudClock = 1 / 20;
      this.hud.update(v, this.timer, { steeringHelp: this.aids.steeringHelp, tractionControl: this.aids.tractionControl, tcActive: this.aids.tractionCut > 0.05, camera: this.rig.mode, muted: this.audio.muted });
      if (this.telemetry.visible) this.telemetry.update(v);
    }
  }

  /** Map credits, plus the car model's author when the chosen car uses a downloaded model (CC BY). */
  private updateCredit(): void {
    if (!this.credit) return;
    const model = MODELS[this.tune.car];
    this.credit.textContent = model ? `${MAALOT_ATTRIBUTION} · ${model.shortCredit}` : MAALOT_ATTRIBUTION;
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.rig.camera.aspect = w / h;
    this.rig.camera.updateProjectionMatrix();
    this.garage.resize(w, h);
  }
}

/** Race starts on the left of the grid, practice in the middle. */
function mode0(mode: RaceMode): number {
  return mode === 'race' ? -2.5 : 0;
}

const root = document.getElementById('app');
if (root) {
  try {
    const app = new App(root);
    // Handy for poking at the physics from the browser console in dev builds.
    if (import.meta.env.DEV) (window as unknown as { apex: App }).apex = app;
  } catch (err) {
    console.error(err);
    root.append(el('div.fatal', {}, el('p', {}, 'This prototype needs WebGL, which this browser could not start.'), el('p', {}, String(err))));
  }
}
