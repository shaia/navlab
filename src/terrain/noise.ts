/**
 * Seeded randomness for the map engine: a small PRNG, a string-to-seed hash, and 2D gradient noise with
 * fractal sums. Everything is deterministic in the seed, so a map named by its seed in a lesson or a question
 * is the same map on every machine and in every build (tests/terrain/noise.test.ts).
 */

/** mulberry32: a 32-bit PRNG, uniform in [0, 1). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seed from a number or a name (FNV-1a over the string's UTF-16 units). */
export function seedOf(s: number | string): number {
  if (typeof s === 'number') return s >>> 0;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export type Noise2 = (x: number, y: number) => number;

/**
 * Perlin gradient noise in about [−1, 1], zero at every lattice point, period 256 lattice units.
 * The permutation table is shuffled by the seed.
 */
export function gradientNoise(seed: number): Noise2 {
  const r = rng(seed);
  const perm = new Uint8Array(512);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  // 8 unit gradients: the axes and the diagonals
  const G2X = [1, -1, 0, 0, Math.SQRT1_2, -Math.SQRT1_2, Math.SQRT1_2, -Math.SQRT1_2];
  const G2Y = [0, 0, 1, -1, Math.SQRT1_2, Math.SQRT1_2, -Math.SQRT1_2, -Math.SQRT1_2];
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const grad = (h: number, x: number, y: number) => G2X[h & 7] * x + G2Y[h & 7] * y;
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const X = xi & 255;
    const Y = yi & 255;
    const aa = perm[perm[X] + Y];
    const ab = perm[perm[X] + Y + 1];
    const ba = perm[perm[X + 1] + Y];
    const bb = perm[perm[X + 1] + Y + 1];
    const u = fade(xf);
    const v = fade(yf);
    const x1 = grad(aa, xf, yf) + u * (grad(ba, xf - 1, yf) - grad(aa, xf, yf));
    const x2 = grad(ab, xf, yf - 1) + u * (grad(bb, xf - 1, yf - 1) - grad(ab, xf, yf - 1));
    // the 2D Perlin range is ±√2/2 for unit gradients; scale to about ±1
    return (x1 + v * (x2 - x1)) * Math.SQRT2;
  };
}

/** Fractal Brownian motion: octaves of noise, each at `lacunarity` × the frequency and `gain` × the amplitude. Normalised to about [−1, 1]. */
export function fbm(n: Noise2, x: number, y: number, octaves = 5, lacunarity = 2, gain = 0.5): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    // each octave is offset so the octaves' lattice points do not coincide
    sum += amp * n(x * f + o * 17.31, y * f - o * 9.73);
    norm += amp;
    amp *= gain;
    f *= lacunarity;
  }
  return sum / norm;
}

/** Ridged multifractal: 1 − |noise|, squared, so crests are sharp lines and valleys broad. In [0, 1]. */
export function ridged(n: Noise2, x: number, y: number, octaves = 4, lacunarity = 2, gain = 0.5): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    const r = 1 - Math.abs(n(x * f + o * 5.17, y * f + o * 11.9));
    sum += amp * r * r;
    norm += amp;
    amp *= gain;
    f *= lacunarity;
  }
  return sum / norm;
}

/** Deterministic pick of one item. */
export const pick = <T>(r: () => number, items: readonly T[]): T => items[Math.floor(r() * items.length)];
