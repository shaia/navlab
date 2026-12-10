/**
 * Drainage on a height grid: depression filling, flow directions, flow accumulation and the stream network.
 *
 * MODEL SPECIFICATION
 *   System      A regular grid of heights h[i + j·nx] (metres), node spacing `cell` metres, j = 0 at the south edge.
 *   Dynamics    Water at a node moves to the one neighbour (of 8) with the steepest drop per metre (D8). Every
 *               node passes on its own unit plus all it received, so acc[k] is the number of nodes that drain
 *               through k (its catchment, in nodes; × cell² gives the area).
 *   Boundary    Edge nodes drain off the map. Before routing, depressions are filled by priority flood with a
 *               small epsilon (Barnes, Lehman & Mulla 2014), so every node has a strictly lower neighbour or is an
 *               edge node: water always reaches the edge and every stream descends all the way.
 *   Ignored     Infiltration, evaporation, channel width, lakes (a filled pit becomes a nearly flat floor).
 *   Valid when  The grid is at least 3 × 3. Heights are finite.
 *   Failure     A large flat area routes along the epsilon gradient of the fill, which is arbitrary but still
 *   modes       descending; the map engine avoids large flats by its noise.
 */

/** Neighbour offsets (di, dj) of D8, and their lengths in node units. */
const DI = [1, 1, 0, -1, -1, -1, 0, 1];
const DJ = [0, 1, 1, 1, 0, -1, -1, -1];
const DL = [1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2];

/** A binary min-heap of node indices keyed by a value array. */
class MinHeap {
  private a: number[] = [];
  constructor(private key: Float32Array | Float64Array) {}
  get size() {
    return this.a.length;
  }
  push(k: number) {
    const a = this.a;
    a.push(k);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.key[a[p]] <= this.key[a[i]]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): number {
    const a = this.a;
    const top = a[0];
    const last = a.pop()!;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && this.key[a[l]] < this.key[a[m]]) m = l;
        if (r < a.length && this.key[a[r]] < this.key[a[m]]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

const isEdge = (i: number, j: number, nx: number, ny: number) => i === 0 || j === 0 || i === nx - 1 || j === ny - 1;

/**
 * Priority-flood fill with epsilon: raise every node that has no way down to the edge until it has one, by at
 * least `eps` per step. Returns a new array; the input is not changed.
 */
export function fillDepressions(h: Float32Array, nx: number, ny: number, eps = 1e-3): Float32Array {
  const out = new Float32Array(h);
  const done = new Uint8Array(nx * ny);
  const heap = new MinHeap(out);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (isEdge(i, j, nx, ny)) {
        const k = i + j * nx;
        done[k] = 1;
        heap.push(k);
      }
    }
  }
  while (heap.size > 0) {
    const c = heap.pop();
    const ci = c % nx;
    const cj = (c - ci) / nx;
    for (let d = 0; d < 8; d++) {
      const ni = ci + DI[d];
      const nj = cj + DJ[d];
      if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
      const n = ni + nj * nx;
      if (done[n]) continue;
      done[n] = 1;
      // Float32 cannot hold every small step: make sure the raised value really is above the node it came from
      if (out[n] <= out[c]) {
        let v = out[c] + eps;
        while (Math.fround(v) <= out[c]) v += eps;
        out[n] = v;
      }
      heap.push(n);
    }
  }
  return out;
}

/**
 * Breach depressions instead of filling them: flood from the edges in order of height, and whenever the flood
 * reaches a node lower than the node it came from (the floor of a closed basin), lower the path back toward the
 * edge until it descends all the way, by at least `eps` per node. The basin then drains through a cut in its rim,
 * as a wadi breaks through a ridge, instead of becoming a flat lake floor. Returns a new array.
 */
export function breachDepressions(h: Float32Array, nx: number, ny: number, eps = 0.01): Float32Array {
  const out = new Float32Array(h);
  const done = new Uint8Array(nx * ny);
  const parent = new Int32Array(nx * ny).fill(-1);
  // the queue keys must not change while queued: key on the height at discovery
  const key = new Float32Array(out);
  const heap = new MinHeap(key);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (isEdge(i, j, nx, ny)) {
        const k = i + j * nx;
        done[k] = 1;
        heap.push(k);
      }
    }
  }
  while (heap.size > 0) {
    const c = heap.pop();
    const ci = c % nx;
    const cj = (c - ci) / nx;
    for (let d = 0; d < 8; d++) {
      const ni = ci + DI[d];
      const nj = cj + DJ[d];
      if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
      const n = ni + nj * nx;
      if (done[n]) continue;
      done[n] = 1;
      parent[n] = c;
      if (out[n] <= out[c]) {
        // cut the path from c toward the edge down below n
        let z = out[n];
        for (let cur = c; cur >= 0; cur = parent[cur]) {
          z -= eps;
          if (out[cur] <= z) break;
          out[cur] = z;
        }
      }
      key[n] = out[n];
      heap.push(n);
    }
  }
  return out;
}

/** D8 receivers: the index each node drains to, or −1 for an edge node (drains off the map). */
export function flowReceivers(h: Float32Array, nx: number, ny: number): Int32Array {
  const rec = new Int32Array(nx * ny).fill(-1);
  for (let j = 1; j < ny - 1; j++) {
    for (let i = 1; i < nx - 1; i++) {
      const k = i + j * nx;
      let best = -1;
      let bestDrop = 0;
      for (let d = 0; d < 8; d++) {
        const n = i + DI[d] + (j + DJ[d]) * nx;
        const drop = (h[k] - h[n]) / DL[d];
        if (drop > bestDrop) {
          bestDrop = drop;
          best = n;
        }
      }
      rec[k] = best;
    }
  }
  return rec;
}

/** Node indices sorted by height, highest first. */
export function byHeightDesc(h: Float32Array): Int32Array {
  const idx = Int32Array.from({ length: h.length }, (_, k) => k);
  idx.sort((a, b) => h[b] - h[a]);
  return idx;
}

/** Flow accumulation in nodes: each node counts itself and everything upstream of it. */
export function accumulation(h: Float32Array, rec: Int32Array, order = byHeightDesc(h)): Float32Array {
  const acc = new Float32Array(h.length).fill(1);
  for (const k of order) {
    const r = rec[k];
    if (r >= 0) acc[r] += acc[k];
  }
  return acc;
}

export interface Stream {
  /** node indices from upstream to downstream; the last node is a confluence or an edge node */
  nodes: number[];
  /** Strahler order of the reach */
  order: number;
}

/**
 * The stream network: every node whose catchment is at least `minNodes`, cut into reaches that run from a source
 * or a confluence down to the next confluence or the edge. Strahler order: a source reach is 1; where two reaches
 * of the same order meet, the order below is one more.
 */
export function streamNetwork(h: Float32Array, rec: Int32Array, acc: Float32Array, minNodes: number, order = byHeightDesc(h)): Stream[] {
  const n = h.length;
  const isStream = new Uint8Array(n);
  for (let k = 0; k < n; k++) if (acc[k] >= minNodes) isStream[k] = 1;
  // donors in the network
  const donors = new Int32Array(n);
  for (let k = 0; k < n; k++) if (isStream[k] && rec[k] >= 0 && isStream[rec[k]]) donors[rec[k]]++;
  // Strahler order, from the top down
  const strahler = new Int32Array(n);
  const maxIn = new Int32Array(n);
  const countMax = new Int32Array(n);
  for (const k of order) {
    if (!isStream[k]) continue;
    if (donors[k] === 0) strahler[k] = 1;
    else strahler[k] = countMax[k] >= 2 ? maxIn[k] + 1 : maxIn[k];
    const r = rec[k];
    if (r >= 0 && isStream[r]) {
      if (strahler[k] > maxIn[r]) {
        maxIn[r] = strahler[k];
        countMax[r] = 1;
      } else if (strahler[k] === maxIn[r]) countMax[r]++;
    }
  }
  // reaches start at a source (no donors) or just below a confluence (receiver of ≥ 2 donors)
  const out: Stream[] = [];
  for (const k of order) {
    if (!isStream[k]) continue;
    if (donors[k] === 1) continue; // inside a reach
    const nodes = [k];
    let c = k;
    for (;;) {
      const r = rec[c];
      if (r < 0 || !isStream[r]) break;
      nodes.push(r);
      if (donors[r] !== 1) break; // a confluence ends this reach and starts the next
      c = r;
    }
    if (nodes.length >= 2) out.push({ nodes, order: strahler[k] });
  }
  return out;
}
