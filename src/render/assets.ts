import { FloatType, RepeatWrapping, SRGBColorSpace, TextureLoader, Vector3, type DataTexture, type Texture } from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';

/**
 * Photo-scanned assets from Poly Haven (https://polyhaven.com), all CC0.
 * They load after the game starts; materials keep their procedural look
 * until each image arrives, so a slow connection never blocks the game.
 *
 *   sky_2k.hdr        Kloofendal 48d Partly Cloudy (Pure Sky), by Greg Zaal
 *   road_*            Asphalt 02
 *   pavement_*        Pavement 02
 *   roof_*            Clay Roof Tiles 02
 *   plaster_*         Beige Wall 001
 *   stone_*           Sandstone Blocks 05
 */
const BASE = `${import.meta.env.BASE_URL}assets/polyhaven/`;
const loader = new TextureLoader();
const cache = new Map<string, Promise<Texture>>();

/** Load one texture map; colour maps are sRGB, data maps (normal, roughness) are linear. */
export function photoTexture(file: string, repeatX = 1, repeatY = repeatX): Promise<Texture> {
  const key = `${file}@${repeatX}x${repeatY}`;
  let p = cache.get(key);
  if (!p) {
    p = loader.loadAsync(BASE + file).then((t) => {
      t.wrapS = t.wrapT = RepeatWrapping;
      t.repeat.set(repeatX, repeatY);
      t.anisotropy = 8;
      if (file.includes('_diff')) t.colorSpace = SRGBColorSpace;
      return t;
    });
    cache.set(key, p);
  }
  return p;
}

/** Raw image (for compositing into canvas textures). */
export function photoImage(file: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = BASE + file;
  });
}

export interface SkyHdr {
  texture: DataTexture;
  /** Direction towards the brightest point of the sky: the sun. */
  sunDirection: Vector3;
  /** Average colour just above the horizon, for matching the fog to the sky. */
  horizon: [number, number, number];
}

/**
 * The sky photograph. We find the sun in the image itself (the brightest
 * pixel) so the light that casts shadows comes from where the sun is in the sky.
 */
export async function loadSkyHdr(): Promise<SkyHdr> {
  const hdr = new RGBELoader().setDataType(FloatType);
  const texture = (await hdr.loadAsync(BASE + 'sky_2k.hdr')) as DataTexture;
  const { width, height, data } = texture.image as unknown as { width: number; height: number; data: Float32Array };
  let best = -1;
  let bi = 0;
  for (let i = 0; i < width * height; i++) {
    const l = data[i * 4] * 0.2126 + data[i * 4 + 1] * 0.7152 + data[i * 4 + 2] * 0.0722;
    if (l > best) {
      best = l;
      bi = i;
    }
  }
  // Equirectangular: row 0 is the top of the sky; u wraps around the horizon.
  const col = bi % width;
  const row = Math.floor(bi / width);
  const u = (col + 0.5) / width;
  const v = 1 - (row + 0.5) / height;
  const elevation = (v - 0.5) * Math.PI;
  const azimuth = (u - 0.5) * 2 * Math.PI;
  const sunDirection = new Vector3(Math.cos(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.sin(azimuth) * Math.cos(elevation)).normalize();
  // Horizon colour: average a band a few degrees above the horizon.
  const r0 = Math.floor(height * 0.44);
  const r1 = Math.floor(height * 0.48);
  const sum = [0, 0, 0];
  let n = 0;
  for (let r = r0; r < r1; r++) {
    for (let c = 0; c < width; c += 4) {
      const i = (r * width + c) * 4;
      sum[0] += data[i];
      sum[1] += data[i + 1];
      sum[2] += data[i + 2];
      n++;
    }
  }
  return { texture, sunDirection, horizon: [sum[0] / n, sum[1] / n, sum[2] / n] };
}
