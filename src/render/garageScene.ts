import {
  BoxGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SpotLight,
  Vector3,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { DT } from '../physics/constants';
import { FlatGround } from '../physics/ground';
import { Vehicle } from '../physics/vehicle';
import type { Tune } from '../tuning/tune';
import { CarModel } from './carModel';
import { signTexture } from './textures';

export type GarageView = 'three-quarter' | 'front' | 'side' | 'rear' | 'wheel';

const VIEWS: Record<GarageView, { pos: [number, number, number]; target: [number, number, number] }> = {
  'three-quarter': { pos: [-4.6, 1.8, -5.2], target: [0, 0.35, 0] },
  front: { pos: [0, 0.32, -6.4], target: [0, 0.32, 0] },
  side: { pos: [-6.2, 0.75, 0.1], target: [0, 0.35, 0.1] },
  rear: { pos: [3.6, 1.4, 5.4], target: [0, 0.4, 0] },
  wheel: { pos: [-2.4, 0.45, -2.4], target: [-0.75, 0.3, -1.21] },
};

/**
 * The garage: a lit bay with a turntable. The car on the turntable is posed
 * by the same physics as on the track: each change re-settles the car on its
 * springs, so ride height, rake and camber are what the simulation will use.
 */
export class GarageScene {
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly car: CarModel;
  vehicle: Vehicle | null = null;
  private turntable = new Group();
  private spinning = true;
  private flyFrom = new Vector3();
  private flyTo = new Vector3();
  private targetFrom = new Vector3();
  private targetTo = new Vector3();
  private fly = 1;

  constructor(dom: HTMLElement, tune: Tune) {
    this.camera = new PerspectiveCamera(40, 1, 0.1, 200);
    this.camera.position.set(...VIEWS['three-quarter'].pos);
    this.controls = new OrbitControls(this.camera, dom);
    this.controls.target.set(...VIEWS['three-quarter'].target);
    this.controls.enableDamping = true;
    this.controls.minDistance = 1.6;
    this.controls.maxDistance = 12;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.addEventListener('start', () => {
      this.spinning = false;
      this.fly = 1;
    });

    const s = this.scene;
    s.background = new Color('#0b0c10');
    s.add(new HemisphereLight('#c9d4ff', '#1a1410', 0.5));
    const key = new DirectionalLight('#ffffff', 0.9);
    key.position.set(-4, 7, -3);
    s.add(key);
    const rim = new DirectionalLight('#ffd9a8', 0.5);
    rim.position.set(5, 3, 6);
    s.add(rim);
    const spot = new SpotLight('#ffffff', 22, 20, 0.6, 0.6, 1.5);
    spot.position.set(0, 7, 0);
    s.add(spot, spot.target);

    // Floor, walls, ceiling light bars.
    const floor = new Mesh(new PlaneGeometry(40, 40), new MeshStandardMaterial({ color: '#1c1d21', roughness: 0.32, metalness: 0.25 }));
    floor.rotation.x = -Math.PI / 2;
    s.add(floor);
    const wallMat = new MeshStandardMaterial({ color: '#15161a', roughness: 0.9 });
    const back = new Mesh(new PlaneGeometry(40, 10), wallMat);
    back.position.set(0, 5, 11);
    back.rotation.y = Math.PI;
    s.add(back);
    const front = new Mesh(new PlaneGeometry(40, 10), wallMat);
    front.position.set(0, 5, -14);
    s.add(front);
    for (const x of [-12, 12]) {
      const side = new Mesh(new PlaneGeometry(30, 10), wallMat);
      side.position.set(x, 5, 0);
      side.rotation.y = x > 0 ? -Math.PI / 2 : Math.PI / 2;
      s.add(side);
    }
    const barMat = new MeshBasicMaterial({ color: new Color(3, 3, 3.2) });
    for (const x of [-2.6, 0, 2.6]) {
      const bar = new Mesh(new BoxGeometry(0.18, 0.05, 6), barMat);
      bar.position.set(x, 6.5, 0);
      s.add(bar);
    }
    const sign = new Mesh(new PlaneGeometry(6, 0.75), new MeshBasicMaterial({ map: signTexture('APEX LAB · TUNING BAY', '#ffc061', '#0b0c10', 1024, 128) }));
    sign.position.set(0, 4.2, 10.95);
    sign.rotation.y = Math.PI;
    s.add(sign);

    // Turntable.
    const table = new Mesh(new CylinderGeometry(3.4, 3.45, 0.06, 64), new MeshStandardMaterial({ color: '#26282e', roughness: 0.45, metalness: 0.6 }));
    table.position.y = 0.03;
    s.add(table);
    const ring = new Mesh(new CircleGeometry(3.55, 64).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: new Color(1.4, 0.9, 0.3) }));
    ring.position.y = 0.002;
    s.add(ring);
    this.turntable.position.y = 0.06;
    s.add(this.turntable);

    this.car = new CarModel(tune);
    this.turntable.add(this.car.root);
    this.settle(tune);
  }

  /** Rebuilds the car and lets it settle on its springs (2 s of simulated time). */
  apply(tune: Tune): void {
    this.car.rebuild(tune);
    this.settle(tune);
  }

  private settle(_tune: Tune): void {
    const v = new Vehicle(this.car.setup.params);
    v.reset(0, 0, 0, 0);
    const ground = new FlatGround();
    for (let i = 0; i < 2 / DT; i++) v.step(DT, ground);
    this.vehicle = v;
    this.car.setPose(v.body.position, v.body.orientation);
    this.car.updateWheels(v);
  }

  setView(view: GarageView): void {
    const v = VIEWS[view];
    this.spinning = false;
    this.turntable.rotation.y = 0;
    this.flyFrom.copy(this.camera.position);
    this.flyTo.set(...v.pos);
    this.targetFrom.copy(this.controls.target);
    this.targetTo.set(...v.target);
    this.fly = 0;
  }

  toggleSpin(): boolean {
    this.spinning = !this.spinning;
    return this.spinning;
  }

  update(dt: number): void {
    if (this.spinning) this.turntable.rotation.y += dt * 0.25;
    if (this.fly < 1) {
      this.fly = Math.min(1, this.fly + dt * 1.6);
      const k = this.fly * this.fly * (3 - 2 * this.fly);
      this.camera.position.lerpVectors(this.flyFrom, this.flyTo, k);
      this.controls.target.lerpVectors(this.targetFrom, this.targetTo, k);
    }
    this.controls.update();
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}
