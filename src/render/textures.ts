import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';

/** Small deterministic random generator so the city looks the same every time. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return [c, ctx];
}

function finish(c: HTMLCanvasElement, repeat = true, srgb = true): Texture {
  const t = new CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function noise(ctx: CanvasRenderingContext2D, w: number, h: number, base: number, spread: number, n: number, rand: () => number): void {
  for (let i = 0; i < n; i++) {
    const v = base + (rand() - 0.5) * spread;
    ctx.fillStyle = `rgb(${v},${v},${v + 2})`;
    ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 1 + rand() * 2);
  }
}

/** Asphalt tile, 14 m wide × 28 m long: edge lines and a dashed centre line. */
export function roadTexture(): Texture {
  const [c, ctx] = canvas(512, 1024);
  const r = rng(7);
  ctx.fillStyle = '#26272b';
  ctx.fillRect(0, 0, 512, 1024);
  noise(ctx, 512, 1024, 40, 26, 26000, r);
  // tyre-polished racing line, darker in the middle of each lane
  const g = ctx.createLinearGradient(0, 0, 512, 0);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.3, 'rgba(0,0,0,0.18)');
  g.addColorStop(0.5, 'rgba(0,0,0,0)');
  g.addColorStop(0.7, 'rgba(0,0,0,0.18)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 1024);
  const px = 512 / 14;
  ctx.fillStyle = '#d9d6cc';
  ctx.fillRect(0.3 * px, 0, 0.15 * px, 1024);
  ctx.fillRect(512 - 0.45 * px, 0, 0.15 * px, 1024);
  ctx.fillStyle = '#d8b24a';
  const py = 1024 / 28;
  for (let y = 0; y < 28; y += 9) ctx.fillRect(256 - 0.08 * px, y * py, 0.16 * px, 3 * py);
  return finish(c);
}

/** Red and white kerb blocks, 2 m per pair. */
export function kerbTexture(): Texture {
  const [c, ctx] = canvas(64, 128);
  ctx.fillStyle = '#c8c4bc';
  ctx.fillRect(0, 0, 64, 128);
  ctx.fillStyle = '#a3242a';
  ctx.fillRect(0, 0, 64, 64);
  return finish(c);
}

export function concreteTexture(): Texture {
  const [c, ctx] = canvas(256, 64);
  const r = rng(3);
  ctx.fillStyle = '#5a5c60';
  ctx.fillRect(0, 0, 256, 64);
  noise(ctx, 256, 64, 92, 30, 3000, r);
  ctx.fillStyle = '#e8e2cf';
  ctx.fillRect(0, 6, 256, 4); // reflective strip
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  for (let x = 0; x < 256; x += 64) ctx.fillRect(x, 0, 2, 64);
  return finish(c);
}

export function gravelTexture(): Texture {
  const [c, ctx] = canvas(128, 128);
  const r = rng(11);
  ctx.fillStyle = '#2c2a27';
  ctx.fillRect(0, 0, 128, 128);
  noise(ctx, 128, 128, 60, 40, 4000, r);
  return finish(c);
}

/**
 * Lit office and flat windows. Each building gets one of a few variants;
 * the alpha-free emissive map makes them glow under the bloom pass.
 */
export function windowTexture(seed: number, warm: boolean): Texture {
  const [c, ctx] = canvas(256, 512);
  const r = rng(seed);
  ctx.fillStyle = '#0b0d12';
  ctx.fillRect(0, 0, 256, 512);
  const cols = 8;
  const rows = 16;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const lit = r() < 0.32;
      if (!lit) {
        ctx.fillStyle = '#12151c';
      } else {
        const hue = warm ? 38 + r() * 12 : 195 + r() * 25;
        const l = 45 + r() * 25;
        ctx.fillStyle = `hsl(${hue}, ${warm ? 70 : 35}%, ${l}%)`;
      }
      ctx.fillRect(x * 32 + 6, y * 32 + 8, 20, 18);
    }
  }
  return finish(c);
}

/** Soft round pool of street light on the road (additive). */
export function lightPoolTexture(): Texture {
  const [c, ctx] = canvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,190,110,0.55)');
  g.addColorStop(0.45, 'rgba(255,170,90,0.22)');
  g.addColorStop(1, 'rgba(255,160,80,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return finish(c, false);
}

/** Dark blob under the car so it sits on the road. */
export function shadowTexture(): Texture {
  const [c, ctx] = canvas(128, 256);
  const g = ctx.createRadialGradient(64, 128, 10, 64, 128, 128);
  g.addColorStop(0, 'rgba(0,0,0,0.75)');
  g.addColorStop(0.6, 'rgba(0,0,0,0.4)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 256);
  return finish(c, false, false);
}

export function checkerTexture(): Texture {
  const [c, ctx] = canvas(128, 32);
  for (let x = 0; x < 16; x++) {
    for (let y = 0; y < 4; y++) {
      ctx.fillStyle = (x + y) % 2 ? '#e9e7e0' : '#15161a';
      ctx.fillRect(x * 8, y * 8, 8, 8);
    }
  }
  return finish(c);
}

/** Text sign (gantry, neon). */
export function signTexture(text: string, fg: string, bg: string, w = 512, h = 96): Texture {
  const [c, ctx] = canvas(w, h);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = fg;
  ctx.font = `700 ${Math.round(h * 0.55)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 2);
  return finish(c, false);
}

/** Race roundel with a number, for the door. */
export function roundelTexture(fg: string, num: string): Texture {
  const [c, ctx] = canvas(128, 128);
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.arc(64, 64, 60, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#111';
  ctx.font = '800 64px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(num, 64, 68);
  return finish(c, false);
}

/* ---------------------------------------------------------------- Daytime ---- */

/** Sunlit asphalt tile, 14 m × 28 m: white edge lines and white dashed centre line (Israeli marking). */
export function dayRoadTexture(photo?: HTMLImageElement): Texture {
  const [c, ctx] = canvas(1024, 2048);
  ctx.scale(2, 2);
  const r = rng(8);
  if (photo) {
    // Real asphalt (one photo tile ≈ 3.5 m), repeated under the paint.
    const tile = 512 / 4;
    for (let y = 0; y < 1024; y += tile) for (let x = 0; x < 512; x += tile) ctx.drawImage(photo, x, y, tile, tile);
  } else {
    ctx.fillStyle = '#5a5b5e';
    ctx.fillRect(0, 0, 512, 1024);
    noise(ctx, 512, 1024, 92, 34, 30000, r);
  }
  // Worn wheel tracks are darker.
  const g = ctx.createLinearGradient(0, 0, 512, 0);
  for (const [at, a] of [[0, 0], [0.2, 0.16], [0.32, 0], [0.68, 0], [0.8, 0.16], [1, 0]] as const) g.addColorStop(at, `rgba(20,20,22,${a})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 1024);
  // A few patched cracks (the photo has its own).
  ctx.strokeStyle = photo ? 'rgba(0,0,0,0)' : 'rgba(30,30,32,0.5)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 14; i++) {
    ctx.beginPath();
    let x = r() * 512;
    let y = r() * 1024;
    ctx.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      x += (r() - 0.5) * 40;
      y += r() * 30;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  const px = 512 / 14;
  ctx.fillStyle = '#e9e7e1';
  ctx.fillRect(0.3 * px, 0, 0.15 * px, 1024);
  ctx.fillRect(512 - 0.45 * px, 0, 0.15 * px, 1024);
  const py = 1024 / 28;
  for (let y = 0; y < 28; y += 9) ctx.fillRect(256 - 0.07 * px, y * py, 0.14 * px, 3 * py);
  return finish(c);
}

/** Grey interlocking paving stones (2 m × 2 m tile). */
export function pavementTexture(): Texture {
  const [c, ctx] = canvas(256, 256);
  const r = rng(21);
  ctx.fillStyle = '#9a9690';
  ctx.fillRect(0, 0, 256, 256);
  const bw = 32;
  const bh = 16;
  for (let y = 0; y < 256; y += bh) {
    const off = (y / bh) % 2 ? bw / 2 : 0;
    for (let x = -bw; x < 256 + bw; x += bw) {
      const v = 140 + (r() - 0.5) * 30;
      ctx.fillStyle = `rgb(${v},${v - 4},${v - 10})`;
      ctx.fillRect(x + off + 1, y + 1, bw - 2, bh - 2);
    }
  }
  noise(ctx, 256, 256, 120, 40, 3000, r);
  return finish(c);
}

/** Painted kerb: red and white blocks (no parking), 1 m per block. */
export function dayKerbTexture(): Texture {
  const [c, ctx] = canvas(64, 128);
  ctx.fillStyle = '#e8e6e0';
  ctx.fillRect(0, 0, 64, 128);
  ctx.fillStyle = '#b8282c';
  ctx.fillRect(0, 0, 64, 64);
  return finish(c);
}

/**
 * Apartment-block facade, 12 m wide × 12 m tall (four floors of 3 m):
 * plaster or stone cladding, aluminium windows with roller shutters
 * at different heights, and a balcony band now and then.
 */
export function facadeTexture(seed: number, base: string, stone: boolean): Texture {
  const [c, ctx] = canvas(512, 512);
  const r = rng(seed);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);
  const m = 512 / 12; // px per metre
  if (stone) {
    // Cut-stone cladding: courses of rectangular blocks with fine joints.
    for (let y = 0; y < 512; y += m * 0.5) {
      const off = r() * m;
      for (let x = -m; x < 512; x += m * (0.8 + r() * 0.6)) {
        const v = (r() - 0.5) * 18;
        ctx.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 250 : 0},${v > 0 ? 240 : 0},${Math.abs(v) / 120})`;
        ctx.fillRect(x + off, y, m * 1.2, m * 0.5);
        ctx.fillStyle = 'rgba(90,80,60,0.25)';
        ctx.fillRect(x + off, y, 1.5, m * 0.5);
      }
      ctx.fillStyle = 'rgba(90,80,60,0.25)';
      ctx.fillRect(0, y, 512, 1.5);
    }
  } else {
    noise(ctx, 512, 512, 200, 30, 6000, r);
  }
  for (let floor = 0; floor < 4; floor++) {
    const y0 = 512 - (floor + 1) * 3 * m;
    const balcony = r() < 0.35;
    for (let col = 0; col < 3; col++) {
      const x0 = col * 4 * m + m * 0.9;
      const w = m * (1.4 + r() * 0.8);
      const h = m * 1.5;
      const wy = y0 + m * 0.7;
      // Frame, dark glass, then the roller shutter coming down from the top.
      ctx.fillStyle = '#d8d8d4';
      ctx.fillRect(x0 - 3, wy - 3, w + 6, h + 6);
      ctx.fillStyle = '#2d3a44';
      ctx.fillRect(x0, wy, w, h);
      ctx.fillStyle = 'rgba(180,200,215,0.25)';
      ctx.fillRect(x0 + 2, wy + 2, w * 0.4, h - 4);
      const shutter = r() < 0.3 ? h : r() * h * 0.7;
      ctx.fillStyle = '#c9c6bd';
      ctx.fillRect(x0, wy, w, shutter);
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      for (let k = 0; k < shutter; k += 4) ctx.fillRect(x0, wy + k, w, 1);
      // Air-conditioner box under some windows (a very local detail).
      if (r() < 0.25) {
        ctx.fillStyle = '#e6e6e2';
        ctx.fillRect(x0 + w * 0.2, wy + h + 6, w * 0.6, m * 0.45);
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.fillRect(x0 + w * 0.25, wy + h + 10, w * 0.5, 2);
      }
    }
    if (balcony) {
      ctx.fillStyle = 'rgba(70,70,70,0.35)';
      ctx.fillRect(0, y0 + 3 * m - m * 0.25, 512, m * 0.25);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(0, y0 + 3 * m - m * 0.95, 512, 2);
    }
  }
  return finish(c);
}

/** Trilingual street-name plate: Hebrew, Arabic, English. */
export function streetSignTexture(he: string, ar: string, en: string): Texture {
  const [c, ctx] = canvas(512, 192);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 512, 192);
  ctx.fillStyle = '#1f3f8f';
  ctx.fillRect(8, 8, 496, 176);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 58px "Arial Hebrew", Arial, sans-serif';
  ctx.fillText(he, 256, 58);
  ctx.font = '600 36px "Geeza Pro", Arial, sans-serif';
  if (ar) ctx.fillText(ar, 256, 112);
  ctx.font = '600 32px system-ui, sans-serif';
  ctx.fillText(en, 256, ar ? 158 : 140);
  return finish(c, false);
}
