import { CanvasTexture, Color, Matrix4, MeshPhysicalMaterial, SRGBColorSpace, type Texture } from 'three';
import type { Finish, Livery, Tune } from '../tuning/tune';
import { rng } from './textures';

/**
 * The paint job: finish, colour, two-tone roof and vinyls.
 *
 * Vinyls are projected onto the body in the shader, from the side and from
 * above, using each pixel's position in the car's own frame. That works on
 * any body, including downloaded models that have no texture coordinates.
 */
export interface BodyBounds {
  frontZ: number;
  rearZ: number;
  yMin: number;
  yMax: number;
  halfWidth: number;
  /** Height above which upward-facing paint counts as roof. */
  roofY: number;
}

const FINISHES: Record<Finish, { roughness: number; metalness: number; clearcoat: number; clearcoatRoughness: number; iridescence?: number }> = {
  gloss: { roughness: 0.3, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.05 },
  metallic: { roughness: 0.38, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.08 },
  pearl: { roughness: 0.3, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.05, iridescence: 0.7 },
  satin: { roughness: 0.55, metalness: 0.3, clearcoat: 0.3, clearcoatRoughness: 0.4 },
  matte: { roughness: 0.78, metalness: 0.05, clearcoat: 0, clearcoatRoughness: 0.5 },
  chrome: { roughness: 0.07, metalness: 1, clearcoat: 1, clearcoatRoughness: 0.02 },
};

/** Factory colours to pick from quickly (the garage also has a free colour picker). */
export const SWATCHES: [string, string][] = [
  ['Race Blue', '#1d4d7a'],
  ['Velvet Red', '#8e0f1c'],
  ['Moon White', '#e9e8e2'],
  ['Magic Black', '#121316'],
  ['Graphite Grey', '#4a4d52'],
  ['Brilliant Silver', '#b9bcc0'],
  ['Mamba Green', '#3f7f3a'],
  ['Phoenix Orange', '#e1641c'],
  ['Energy Blue', '#2a7fd4'],
  ['Sunflower Yellow', '#e8b818'],
];

export class PaintJob {
  readonly material: MeshPhysicalMaterial;
  private readonly uniforms = {
    uSide: { value: null as Texture | null },
    uTop: { value: null as Texture | null },
    uVinyl: { value: 0 },
    uBounds: { value: [0, 1, 0, 1] as number[] }, // frontZ, rearZ, yMin, yMax
    uHalfW: { value: 0.9 },
    uRoofY: { value: 1 },
    uRoofOn: { value: 0 },
    uRoofColor: { value: new Color() },
    uW2B: { value: new Matrix4() },
  };

  constructor(tune: Tune) {
    const f = FINISHES[tune.finish] ?? FINISHES.metallic;
    const m = new MeshPhysicalMaterial({ color: new Color(tune.paint), vertexColors: true, ...f, iridescenceIOR: 1.35 });
    if (!f.iridescence) m.iridescence = 0;
    const u = this.uniforms;
    if (tune.livery !== 'none') {
      const [side, top] = vinylTextures(tune.livery, tune.liveryColor, tune.liveryColor2);
      u.uSide.value = side;
      u.uTop.value = top;
      u.uVinyl.value = 1;
    }
    if (tune.roof !== 'body') {
      u.uRoofOn.value = 1;
      u.uRoofColor.value.set(tune.roof === 'black' ? '#0f1012' : tune.roof === 'white' ? '#ecebe6' : tune.liveryColor);
    }
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, u);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform mat4 uW2B;\nvarying vec3 vPaintPos;\nvarying vec3 vPaintNormal;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
  vec4 paintWorld = modelMatrix * vec4(transformed, 1.0);
  vPaintPos = (uW2B * paintWorld).xyz;
  vPaintNormal = normalize(mat3(uW2B) * normalize(mat3(modelMatrix) * objectNormal));`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform sampler2D uSide;
uniform sampler2D uTop;
uniform float uVinyl;
uniform vec4 uBounds;
uniform float uHalfW;
uniform float uRoofY;
uniform float uRoofOn;
uniform vec3 uRoofColor;
varying vec3 vPaintPos;
varying vec3 vPaintNormal;`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
  {
    vec3 pp = vPaintPos;
    vec3 pn = normalize(vPaintNormal);
    // Only recolour paint, not the dark trims that share vertex colours.
    float isPaint = step(0.5, vColor.r);
    if (uRoofOn > 0.5 && pp.y > uRoofY && pn.y > 0.35) diffuseColor.rgb = mix(diffuseColor.rgb, uRoofColor, isPaint);
    if (uVinyl > 0.5) {
      float pu = clamp((pp.z - uBounds.x) / (uBounds.y - uBounds.x), 0.0, 1.0);
      float pv = clamp((pp.y - uBounds.z) / (uBounds.w - uBounds.z), 0.0, 1.0);
      vec4 sv = texture2D(uSide, vec2(pu, pv));
      vec4 tv = texture2D(uTop, vec2(pp.x / (2.0 * uHalfW) + 0.5, 1.0 - pu));
      float sideW = smoothstep(0.45, 0.75, abs(pn.x)) * isPaint;
      float topW = smoothstep(0.5, 0.8, pn.y) * isPaint;
      diffuseColor.rgb = mix(diffuseColor.rgb, sv.rgb, sv.a * sideW);
      diffuseColor.rgb = mix(diffuseColor.rgb, tv.rgb, tv.a * topW);
    }
  }`,
        );
    };
    m.customProgramCacheKey = () => 'paint-job';
    this.material = m;
  }

  setBounds(b: BodyBounds): void {
    this.uniforms.uBounds.value = [b.frontZ, b.rearZ, b.yMin, b.yMax];
    this.uniforms.uHalfW.value = b.halfWidth;
    this.uniforms.uRoofY.value = b.roofY;
  }

  /** The car moves: keep the projection fixed to the body (call each frame). */
  setWorldToBody(m: Matrix4): void {
    this.uniforms.uW2B.value.copy(m);
  }
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('no 2D canvas');
  return [c, ctx];
}

function tex(c: HTMLCanvasElement): Texture {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * Side view (1024 × 256: front at the left, roof at the top) and top view
 * (256 × 1024: front at the top). Transparent where there is no vinyl.
 */
export function vinylTextures(design: Livery, c1: string, c2: string): [Texture, Texture] {
  const [sc, s] = canvas(1024, 256);
  const [tc, t] = canvas(256, 1024);
  const W = 1024;
  const H = 256;
  const r = rng(53);
  switch (design) {
    case 'stripes': {
      // Twin racing stripes over bonnet, roof and boot, with pinstripe edges.
      for (const x0 of [86, 142]) {
        t.fillStyle = c2;
        t.fillRect(x0 - 3, 0, 34, 1024);
        t.fillStyle = c1;
        t.fillRect(x0, 0, 28, 1024);
      }
      break;
    }
    case 'sideline': {
      s.fillStyle = c1;
      s.fillRect(W * 0.06, H * 0.44, W * 0.88, H * 0.045);
      s.fillStyle = c2;
      s.fillRect(W * 0.08, H * 0.5, W * 0.84, H * 0.015);
      break;
    }
    case 'hockey': {
      // A band along the shoulder that turns down behind the door.
      s.lineCap = 'round';
      s.lineJoin = 'round';
      const path = (): void => {
        s.beginPath();
        s.moveTo(W * 0.04, H * 0.4);
        s.lineTo(W * 0.66, H * 0.4);
        s.quadraticCurveTo(W * 0.76, H * 0.4, W * 0.77, H * 0.62);
        s.lineTo(W * 0.78, H * 0.9);
      };
      s.strokeStyle = c2;
      s.lineWidth = 30;
      path();
      s.stroke();
      s.strokeStyle = c1;
      s.lineWidth = 20;
      path();
      s.stroke();
      break;
    }
    case 'fade': {
      // Colour rising from the sills, broken into slashes towards the rear.
      const g = s.createLinearGradient(0, H, 0, H * 0.35);
      g.addColorStop(0, c1);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      s.fillStyle = g;
      s.fillRect(0, 0, W, H);
      s.fillStyle = c2;
      for (let i = 0; i < 6; i++) {
        const x = W * (0.55 + i * 0.07);
        s.beginPath();
        s.moveTo(x, H * 0.9);
        s.lineTo(x + 40, H * 0.9);
        s.lineTo(x + 90, H * 0.45);
        s.lineTo(x + 70, H * 0.45);
        s.fill();
      }
      break;
    }
    case 'checker': {
      // Chequered flag that dissolves towards the front.
      const q = 22;
      for (let y = 0; y < H; y += q) {
        for (let x = 0; x < W; x += q) {
          const fade = Math.max(0, (x / W - 0.35) / 0.65);
          if (r() > fade * 1.3) continue;
          s.fillStyle = ((x + y) / q) % 2 ? c1 : c2;
          s.fillRect(x, y, q, q);
        }
      }
      break;
    }
    case 'splash': {
      // Paint splashes at both ends.
      for (let i = 0; i < 70; i++) {
        const front = i % 2 === 0;
        const x = front ? r() * W * 0.32 : W * (0.68 + r() * 0.32);
        const y = H * (0.25 + r() * 0.65);
        const rad = 6 + r() * 34;
        s.fillStyle = r() < 0.6 ? c1 : c2;
        s.beginPath();
        s.ellipse(x, y, rad * 1.4, rad, r() * Math.PI, 0, Math.PI * 2);
        s.fill();
      }
      break;
    }
    case 'roundel': {
      // Race number on the doors (88 reads the same mirrored on the right-hand side).
      const cx = W * 0.47;
      const cy = H * 0.5;
      s.fillStyle = '#f4f4f2';
      s.beginPath();
      s.ellipse(cx, cy, 70, 78, 0, 0, Math.PI * 2);
      s.fill();
      s.lineWidth = 10;
      s.strokeStyle = c1;
      s.stroke();
      s.fillStyle = '#111';
      s.font = '800 96px system-ui, sans-serif';
      s.textAlign = 'center';
      s.textBaseline = 'middle';
      s.fillText('88', cx, cy + 6);
      s.fillStyle = c1;
      s.fillRect(W * 0.1, H * 0.78, W * 0.8, H * 0.05);
      break;
    }
    case 'none':
      break;
  }
  return [tex(sc), tex(tc)];
}
