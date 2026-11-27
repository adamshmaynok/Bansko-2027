import { PerspectiveCamera, Quaternion, Vector3 } from 'three';

const MODES = ['Chase', 'Far chase', 'Bonnet', 'Wheel view'] as const;
export type CameraMode = (typeof MODES)[number];

const _fwd = new Vector3();
const _vel = new Vector3();
const _dir = new Vector3();
const _want = new Vector3();
const _look = new Vector3();

/**
 * Chase camera. It follows a blend of where the car points and where it is
 * going, so in a drift you see the car's angle instead of staring at its boot.
 */
export class CameraRig {
  readonly camera: PerspectiveCamera;
  private modeIndex = 0;
  private dir = new Vector3(0, 0, -1);
  private snap = true;

  constructor(aspect: number) {
    this.camera = new PerspectiveCamera(62, aspect, 0.1, 2500);
  }

  get mode(): CameraMode {
    return MODES[this.modeIndex];
  }

  next(): void {
    this.modeIndex = (this.modeIndex + 1) % MODES.length;
    this.snap = true;
  }

  cut(): void {
    this.snap = true;
  }

  update(dt: number, pos: Vector3, rot: Quaternion, velocity: Vector3): void {
    const cam = this.camera;
    _fwd.set(0, 0, -1).applyQuaternion(rot);
    _fwd.y = 0;
    _fwd.normalize();
    const speed = Math.hypot(velocity.x, velocity.z);

    if (this.mode === 'Bonnet' || this.mode === 'Wheel view') {
      const local = this.mode === 'Bonnet' ? _want.set(0, 0.52, -0.3) : _want.set(-1.15, -0.05, -0.2);
      cam.position.copy(local.applyQuaternion(rot).add(pos));
      cam.quaternion.copy(rot);
      cam.fov = 70;
      cam.updateProjectionMatrix();
      return;
    }

    // Blend heading and travel direction (more travel at speed).
    _vel.set(velocity.x, 0, velocity.z);
    if (speed > 2) _vel.normalize();
    else _vel.copy(_fwd);
    const w = Math.min(1, speed / 25) * 0.55;
    _dir.copy(_fwd).multiplyScalar(1 - w).addScaledVector(_vel, w).normalize();
    const k = this.snap ? 1 : 1 - Math.exp(-dt * 4);
    this.dir.lerp(_dir, k).normalize();

    const far = this.mode === 'Far chase';
    const dist = far ? 9.5 : 6.2;
    const height = far ? 3.4 : 2.1;
    _want.copy(pos).addScaledVector(this.dir, -dist);
    _want.y = pos.y + height;
    const kp = this.snap ? 1 : 1 - Math.exp(-dt * 10);
    cam.position.lerp(_want, kp);
    _look.copy(pos).addScaledVector(this.dir, 3.5);
    _look.y = pos.y + 0.7;
    cam.lookAt(_look);
    const fov = 60 + Math.min(14, speed * 0.18);
    cam.fov += (fov - cam.fov) * Math.min(1, dt * 3);
    cam.updateProjectionMatrix();
    this.snap = false;
  }
}
