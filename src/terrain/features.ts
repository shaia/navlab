/**
 * What stands on a generated map besides its relief: wadis, peaks and height points, a triangulation point,
 * villages with their buildings, roads, dirt tracks and footpaths, springs, ruins, an antenna, woods and orchards.
 *
 * MODEL SPECIFICATION
 *   System      A Terrain (src/terrain/heightmap.ts) and a seed. All placement is deterministic in both.
 *   Dynamics    Wadis: the stream network with a catchment of at least `wadiArea` m². Peaks: nodes highest within
 *               `peakRadius` metres. Villages: gentle, mid-height, dry sites at least `villageGap` apart. Roads
 *               and tracks: least-cost paths (Dijkstra on the 8-neighbour grid), the cost of a step growing with the
 *               square of its slope and with crossing a wadi, so a road follows contours and crosses valleys once.
 *               Springs sit on wadis where the slope eases; woods on steeper north-facing slopes; orchards near
 *               villages on flat ground.
 *   Boundary    Features keep `margin` metres from the map edge, except roads, which leave the map.
 *   Ignored     Land ownership, real settlement patterns, names (fictional, from a fixed list).
 *   Valid when  The map is at least 2 km on a side (smaller maps may get no village).
 *   Failure     A map with no gentle ground gets no village and so no roads; the generator then places one
 *   modes       village at the gentlest site anyway.
 */

import { rng, seedOf } from './noise';
import { streamNetwork } from './drainage';
import type { Terrain } from './heightmap';
import type { Pt } from './geo';

export interface Wadi {
  points: Pt[];
  /** Strahler order: 1 = a gully, 3+ = a main wadi */
  order: number;
}

export interface PointFeature {
  id: string;
  kind: 'peak' | 'trig' | 'spring' | 'ruin' | 'antenna' | 'building' | 'watertower';
  at: Pt;
  /** height in whole metres, for peaks and the trig point */
  z?: number;
  /** a name, when the map prints one */
  name?: string;
}

export interface Village {
  id: string;
  name: string;
  at: Pt;
  /** building footprints: centre, half-size in metres, rotation in radians */
  buildings: { at: Pt; half: number; rot: number }[];
}

export interface Way {
  id: string;
  kind: 'road' | 'track' | 'path';
  points: Pt[];
}

export interface Area {
  kind: 'wood' | 'orchard';
  /** grid nodes covered */
  nodes: Uint8Array;
}

export interface MapFeatures {
  wadis: Wadi[];
  points: PointFeature[];
  villages: Village[];
  ways: Way[];
  /** node masks of land cover */
  wood: Uint8Array;
  orchard: Uint8Array;
}

export interface FeatureOptions {
  seed?: number | string;
  /** catchment for a drawn wadi, m² */
  wadiArea?: number;
  peakRadius?: number;
  villageGap?: number;
  villages?: number;
  margin?: number;
  /** share of the map covered by woods, 0..1 (0: none, as in the desert) */
  woodCover?: number;
}

/** Fictional names. None is meant to be a real place. */
const VILLAGE_NAMES = ['גבעת אלונים', 'מצפה סלעית', 'כפר שקדייה', 'נווה רותמים', 'עין צוקים', 'מעלה חרובים', 'רמת אשחר', 'גבעת קורנית'];
const PEAK_NAMES = ['הר אשחר', 'גבעת הסלעים', 'הר כרכום', 'ראש הצוק', 'גבעת השקד', 'הר הנץ'];
const RUIN_NAMES = ['ח׳ אום רתם', 'ח׳ סלעית', 'ח׳ אל-בוטם'];
const SPRING_NAMES = ['עין חרוב', 'עין הנקרה', 'עין רתמה'];

const DI = [1, 1, 0, -1, -1, -1, 0, 1];
const DJ = [0, 1, 1, 1, 0, -1, -1, -1];
const DL = [1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2];

/** Least-cost path between two nodes; returns node indices from a to b (exported for src/terrain/trails.ts). */
export function leastCostPath(t: Terrain, a: number, b: number, wet: Uint8Array, slopeWeight: number, onWay?: Uint8Array): number[] {
  const { nx, ny, h, cell } = t;
  const n = nx * ny;
  const cost = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const heap: number[] = [];
  const key = cost;
  const push = (k: number) => {
    heap.push(k);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (key[heap[p]] <= key[heap[i]]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && key[heap[l]] < key[heap[m]]) m = l;
        if (r < heap.length && key[heap[r]] < key[heap[m]]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  cost[a] = 0;
  push(a);
  const done = new Uint8Array(n);
  while (heap.length) {
    const c = pop();
    if (done[c]) continue;
    done[c] = 1;
    if (c === b) break;
    const ci = c % nx;
    const cj = (c - ci) / nx;
    for (let d = 0; d < 8; d++) {
      const ii = ci + DI[d];
      const jj = cj + DJ[d];
      if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
      const k = ii + jj * nx;
      if (done[k]) continue;
      const run = DL[d] * cell;
      const s = Math.abs(h[k] - h[c]) / run;
      let step = run * (1 + slopeWeight * s * s);
      if (wet[k] && !wet[c]) step += 400; // a crossing costs like 400 m of road: cross once, at a good place
      if (onWay && onWay[k]) step *= 0.5; // join an existing way rather than run beside it
      const nc = cost[c] + step;
      if (nc < cost[k]) {
        cost[k] = nc;
        prev[k] = c;
        push(k);
      }
    }
  }
  const path: number[] = [];
  for (let k = b; k !== -1; k = prev[k]) path.push(k);
  return path.reverse();
}

/** Douglas–Peucker simplification of a polyline (metres). */
export function simplify(pts: Pt[], tol: number): Pt[] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    const [ax, ay] = pts[s];
    const [bx, by] = pts[e];
    const L = Math.hypot(bx - ax, by - ay) || 1;
    let best = -1;
    let bestD = tol;
    for (let i = s + 1; i < e; i++) {
      const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L;
      if (d > bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([s, best], [best, e]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Chaikin corner cutting: a smoother polyline with the same ends. */
export function smooth(pts: Pt[], passes = 2): Pt[] {
  let p = pts;
  for (let k = 0; k < passes; k++) {
    if (p.length < 3) return p;
    const q: Pt[] = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const [ax, ay] = p[i];
      const [bx, by] = p[i + 1];
      q.push([0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by], [0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by]);
    }
    q.push(p[p.length - 1]);
    p = q;
  }
  return p;
}

export function placeFeatures(t: Terrain, o: FeatureOptions = {}): MapFeatures {
  const { nx, ny, cell, h, width, height } = t;
  const r = rng(seedOf(o.seed ?? `${t.spec.seed}:features`));
  const margin = o.margin ?? 250;
  const inside = (p: Pt, m = margin) => p[0] >= m && p[1] >= m && p[0] <= width - m && p[1] <= height - m;

  // wadis
  const wadiNodes = Math.max(4, Math.round((o.wadiArea ?? 150_000) / (cell * cell)));
  const streams = streamNetwork(h, t.rec, t.acc, wadiNodes, t.order);
  const wet = new Uint8Array(nx * ny);
  const wadis: Wadi[] = streams.map((s) => {
    for (const k of s.nodes) wet[k] = 1;
    return { points: smooth(s.nodes.map(t.pointOf), 2), order: s.order };
  });

  // peaks: highest within peakRadius
  const R = Math.max(2, Math.round((o.peakRadius ?? 450) / cell));
  const peaks: { k: number; z: number }[] = [];
  for (let j = R; j < ny - R; j++) {
    for (let i = R; i < nx - R; i++) {
      const k = i + j * nx;
      const z = h[k];
      let top = true;
      for (let dj = -R; dj <= R && top; dj++) {
        for (let di = -R; di <= R; di++) {
          if ((di || dj) && h[k + di + dj * nx] >= z && di * di + dj * dj <= R * R) {
            top = false;
            break;
          }
        }
      }
      if (top && inside(t.pointOf(k))) peaks.push({ k, z });
    }
  }
  peaks.sort((a, b) => b.z - a.z);
  const points: PointFeature[] = [];
  peaks.forEach((p, i) => {
    const at = t.pointOf(p.k);
    const z = Math.round(p.z);
    if (i === 0) points.push({ id: 'trig', kind: 'trig', at, z, name: PEAK_NAMES[Math.floor(r() * PEAK_NAMES.length)] });
    else points.push({ id: `peak-${i}`, kind: 'peak', at, z, name: i === 1 ? PEAK_NAMES[(PEAK_NAMES.indexOf(points[0].name!) + 1) % PEAK_NAMES.length] : undefined });
  });
  // an antenna on the second-highest peak, beside its height point
  if (peaks.length > 1) {
    const [x, y] = t.pointOf(peaks[1].k);
    points.push({ id: 'antenna', kind: 'antenna', at: [x + 40, y + 30] });
  }

  // villages: gentle, mid-height, dry, apart
  const want = o.villages ?? 2;
  const gap = o.villageGap ?? 1800;
  const zMid = t.min + 0.35 * (t.max - t.min);
  const cand: { k: number; score: number }[] = [];
  const stride = Math.max(1, Math.round(100 / cell));
  for (let j = 0; j < ny; j += stride) {
    for (let i = 0; i < nx; i += stride) {
      const k = i + j * nx;
      const p = t.pointOf(k);
      if (!inside(p, margin + 300) || wet[k]) continue;
      const s = t.slopeAt(p[0], p[1]);
      const score = s * 10 + Math.abs(h[k] - zMid) / (t.max - t.min) + r() * 0.15;
      cand.push({ k, score });
    }
  }
  cand.sort((a, b) => a.score - b.score);
  const vSites: number[] = [];
  for (const c of cand) {
    if (vSites.length >= want) break;
    const p = t.pointOf(c.k);
    if (vSites.every((v) => Math.hypot(...(t.pointOf(v).map((q, i) => q - p[i]) as [number, number])) >= gap)) vSites.push(c.k);
  }
  const names = [...VILLAGE_NAMES];
  const villages: Village[] = vSites.map((k, vi) => {
    const at = t.pointOf(k);
    const name = names.splice(Math.floor(r() * names.length), 1)[0];
    const buildings: Village['buildings'] = [];
    const n = 16 + Math.floor(r() * 12);
    const rot0 = r() * Math.PI;
    for (let tries = 0; tries < 200 && buildings.length < n; tries++) {
      const ang = r() * Math.PI * 2;
      const rad = 30 + Math.sqrt(r()) * 190;
      const p: Pt = [at[0] + rad * Math.cos(ang), at[1] + rad * Math.sin(ang)];
      if (wet[t.nodeAt(p[0], p[1])] || t.slopeAt(p[0], p[1]) > 0.25) continue;
      if (buildings.some((q) => Math.hypot(q.at[0] - p[0], q.at[1] - p[1]) < 34)) continue;
      buildings.push({ at: p, half: 8 + r() * 6, rot: rot0 + (r() < 0.5 ? 0 : Math.PI / 2) + (r() - 0.5) * 0.2 });
    }
    return { id: `village-${vi + 1}`, name, at, buildings };
  });
  villages.forEach((v, vi) => {
    const [x, y] = v.at;
    points.push({ id: `watertower-${vi + 1}`, kind: 'watertower', at: [x + 210, y + 90] });
  });

  // ways
  const ways: Way[] = [];
  const onWay = new Uint8Array(nx * ny);
  const addWay = (id: string, kind: Way['kind'], a: number, b: number, slopeWeight: number) => {
    const nodes = leastCostPath(t, a, b, wet, slopeWeight, onWay);
    for (const k of nodes) onWay[k] = 1;
    const pts = smooth(simplify(nodes.map(t.pointOf), cell * 0.6), 2);
    ways.push({ id, kind, points: pts });
    return nodes;
  };
  const edgeNode = (side: 'w' | 'e' | 's' | 'n', along: number) => {
    const i = side === 'w' ? 0 : side === 'e' ? nx - 1 : Math.round(along * (nx - 1));
    const j = side === 's' ? 0 : side === 'n' ? ny - 1 : Math.round(along * (ny - 1));
    return i + j * nx;
  };
  if (villages.length > 0) {
    const v0 = t.nodeAt(...villages[0].at);
    // the main road crosses the map west to east through the first village
    addWay('road-1', 'road', edgeNode('w', 0.3 + r() * 0.4), v0, 60);
    addWay('road-2', 'road', v0, edgeNode('e', 0.3 + r() * 0.4), 60);
    if (villages.length > 1) addWay('track-1', 'track', t.nodeAt(...villages[1].at), v0, 25);
    // a dirt track to the south edge, a footpath to the trig point
    const vLast = t.nodeAt(...villages[villages.length - 1].at);
    addWay('track-2', 'track', vLast, edgeNode('s', 0.2 + r() * 0.6), 25);
    const trig = points.find((p) => p.kind === 'trig');
    if (trig) addWay('path-1', 'path', v0, t.nodeAt(trig.at[0], trig.at[1] - 20), 6);
  }

  // springs: on a wadi of order ≥ 2 where the slope eases, away from villages
  let springs = 0;
  for (const s of streams) {
    if (springs >= 2) break;
    if (s.order < 2 || s.nodes.length < 8) continue;
    const k = s.nodes[Math.floor(s.nodes.length * 0.4)];
    const p = t.pointOf(k);
    if (!inside(p) || villages.some((v) => Math.hypot(v.at[0] - p[0], v.at[1] - p[1]) < 600)) continue;
    points.push({ id: `spring-${springs + 1}`, kind: 'spring', at: p, name: SPRING_NAMES[springs] });
    springs++;
  }

  // a ruin on a low hill, a lone building by a track
  const lowPeak = peaks.slice(2).find((p) => villages.every((v) => Math.hypot(v.at[0] - t.pointOf(p.k)[0], v.at[1] - t.pointOf(p.k)[1]) > 900));
  if (lowPeak) {
    const [x, y] = t.pointOf(lowPeak.k);
    points.push({ id: 'ruin-1', kind: 'ruin', at: [x - 60, y - 40], name: RUIN_NAMES[Math.floor(r() * RUIN_NAMES.length)] });
  }
  const track = ways.find((w) => w.kind === 'track');
  if (track && track.points.length > 4) {
    // beside the track, on gentle dry ground, as far along it as such ground allows
    for (let f = 0.6; f < 0.95; f += 0.05) {
      const p = track.points[Math.floor(track.points.length * f)];
      const b: Pt = [p[0] + 45, p[1] + 25];
      if (inside(b) && t.slopeAt(b[0], b[1]) < 0.15 && !wet[t.nodeAt(b[0], b[1])]) {
        points.push({ id: 'building-1', kind: 'building', at: b });
        break;
      }
    }
  }

  // land cover: woods on the steeper north-facing slopes, the top `woodCover` share of them; orchards on flat
  // ground near villages
  const wood = new Uint8Array(nx * ny);
  const orchard = new Uint8Array(nx * ny);
  const cover = o.woodCover ?? 0.14;
  const score = new Float32Array(nx * ny).fill(-Infinity);
  const wr = rng(seedOf(`${t.spec.seed}:wood`));
  for (let j = 1; j < ny - 1; j++) {
    for (let i = 1; i < nx - 1; i++) {
      const k = i + j * nx;
      const p = t.pointOf(k);
      // a north-facing slope falls toward the north: height decreases with y
      const north = -(h[k + nx] - h[k - nx]) / (2 * cell);
      const s = t.slopeAt(p[0], p[1]);
      if (!wet[k] && !onWay[k]) score[k] = north + 0.4 * s + 0.04 * wr();
      if (s < 0.06 && !wet[k] && !onWay[k] && villages.some((v) => {
        const d = Math.hypot(v.at[0] - p[0], v.at[1] - p[1]);
        return d > 260 && d < 600;
      })) orchard[k] = 1;
    }
  }
  if (cover > 0) {
    const sorted = Array.from(score).filter(Number.isFinite).sort((a, b) => b - a);
    const cut = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * cover))];
    for (let k = 0; k < score.length; k++) if (score[k] >= cut) wood[k] = 1;
  }

  // a wood is a patch, not a speckle: keep nodes with most of their 3 × 3 neighbourhood wooded, twice
  for (let pass = 0; pass < 2; pass++) {
    const prev = wood.slice();
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const k = i + j * nx;
        let c = 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) c += prev[k + di + dj * nx];
        wood[k] = c >= 5 ? 1 : 0;
      }
    }
  }

  return { wadis, points, villages, ways, wood, orchard };
}
