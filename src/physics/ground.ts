import { Vector3 } from 'three';

/** What a wheel finds when it looks down. */
export interface GroundSample {
  height: number;
  normal: Vector3;
  /** Friction multiplier: 1 asphalt, ~0.9 kerb, ~0.6 run-off. */
  grip: number;
}

export interface WallHit {
  depth: number; // m of penetration
  nx: number; // horizontal normal pointing back onto the track
  nz: number;
}

/** The physics only needs these two questions answered by the world. */
export interface Ground {
  sample(x: number, z: number, out: GroundSample): void;
  wallContact(x: number, z: number, out: WallHit): boolean;
}

export function newGroundSample(): GroundSample {
  return { height: 0, normal: new Vector3(0, 1, 0), grip: 1 };
}

/** An endless flat car park, used by the garage and the tests. */
export class FlatGround implements Ground {
  constructor(private readonly grip = 1) {}

  sample(_x: number, _z: number, out: GroundSample): void {
    out.height = 0;
    out.normal.set(0, 1, 0);
    out.grip = this.grip;
  }

  wallContact(): boolean {
    return false;
  }
}
