/**
 * Print the facts of a generated map, for writing lessons and questions: every named feature with its map point,
 * grid coordinates, height and grid references; distances and azimuths between them; the length of every way.
 *
 *   npx tsx scripts/map-facts.ts hills            # the facts sheet
 *   npx tsx scripts/map-facts.ts hills 1200 3400  # one point: height, grid coordinates, references, slope
 *
 * Every number a question relies on comes from here (or from the engine in a test), never from eyeballing.
 */

import { buildMap } from '../src/terrain/map.ts';
import { PRESETS, isPreset } from '../src/terrain/presets.ts';
import { azimuth, backAzimuth, degToMils, dist, pathLength, type Pt } from '../src/terrain/geo.ts';
import { formatGridRef } from '../src/terrain/gridref.ts';

const [name = 'hills', xs, ys] = process.argv.slice(2);
if (!isPreset(name)) {
  console.error(`unknown preset ${name}; presets: ${Object.keys(PRESETS).join(', ')}`);
  process.exit(1);
}
const m = buildMap(PRESETS[name]);
const t = m.terrain;
const r1 = (x: number) => Math.round(x * 10) / 10;

const describe = (p: Pt) => {
  const g = m.toGrid(p);
  return `map (${Math.round(p[0])}, ${Math.round(p[1])}) · grid E ${Math.floor(g.e)} N ${Math.floor(g.n)} · ref ${formatGridRef(g, 3)} | ${formatGridRef(g, 4)} | ${formatGridRef(g, 5)} · height ${r1(t.at(p[0], p[1]))} m · slope ${Math.round(t.slopeAt(p[0], p[1]) * 100)}%`;
};

if (xs !== undefined && ys !== undefined) {
  console.log(describe([Number(xs), Number(ys)]));
  process.exit(0);
}

console.log(`# ${name}: ${t.width} × ${t.height} m, heights ${r1(t.min)}–${r1(t.max)} m, contours every ${m.interval} m (index every ${m.interval * m.indexEvery} m), scale 1:${m.scale}`);
console.log(`origin (SW corner) E ${m.origin.e} N ${m.origin.n}; grid lines every 1000 m\n`);

const named: { id: string; label: string; at: Pt }[] = [];
console.log('## villages');
for (const v of m.features.villages) {
  console.log(`- ${v.id} "${v.name}" (${v.buildings.length} buildings): ${describe(v.at)}`);
  named.push({ id: v.id, label: v.name, at: v.at });
}
console.log('\n## points');
for (const p of m.features.points) {
  console.log(`- ${p.id} [${p.kind}]${p.name ? ` "${p.name}"` : ''}${p.z !== undefined ? ` printed ${p.z}` : ''}: ${describe(p.at)}`);
  if (p.kind !== 'peak' || p.name) named.push({ id: p.id, label: p.name ?? p.kind, at: p.at });
}
console.log('\n## ways');
for (const w of m.features.ways) {
  const a = w.points[0];
  const b = w.points[w.points.length - 1];
  console.log(`- ${w.id} [${w.kind}] length ${Math.round(pathLength(w.points))} m (straight ${Math.round(dist(a, b))} m), from ${describe(a)}\n    to ${describe(b)}`);
}
console.log(`\n## wadis: ${m.features.wadis.length} reaches; main (order ≥ 3):`);
for (const w of m.features.wadis.filter((w) => w.order >= 3)) {
  const a = w.points[0];
  const b = w.points[w.points.length - 1];
  console.log(`- order ${w.order}, ${Math.round(pathLength(w.points))} m, from ${describe(a)}\n    to ${describe(b)}`);
}
console.log('\n## between named features: distance (m), azimuth (°, אלפיות), back azimuth');
for (let i = 0; i < named.length; i++) {
  for (let j = i + 1; j < named.length; j++) {
    const a = named[i];
    const b = named[j];
    const az = azimuth(a.at, b.at);
    console.log(`- ${a.id} → ${b.id}: ${Math.round(dist(a.at, b.at))} m, az ${r1(az)}° (${Math.round(degToMils(az))}), back ${r1(backAzimuth(az))}°`);
  }
}
