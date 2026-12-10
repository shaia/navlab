/**
 * What an observer sees on a generated map, for writing chapter 4 (orientation): every landmark's grid and magnetic
 * azimuth, distance, vertical angle and whether it is in view; resection checks; and a search for viewpoints.
 *
 *   npx tsx scripts/view-facts.ts ridges 3500 1000                 # sightings from one point (several: x y x y …)
 *   npx tsx scripts/view-facts.ts ridges 3500 1000 --resect antenna trig watertower-2
 *                                                                  # the fix from exact bearings, and the error a
 *                                                                  # 2° misreading of the last bearing causes
 *   npx tsx scripts/view-facts.ts ridges --search                  # unnamed spots that see three landmarks with
 *                                                                  # good cuts (step 250 m)
 *
 * Magnetic azimuths use the course's declination (+5° E): θ_mag = θ_grid − 5°. Every number a lesson or question
 * states about what is seen comes from here or from src/terrain/orientation.ts in a test, never from eyeballing.
 */

import { buildMap } from '../src/terrain/map.ts';
import { PRESETS, isPreset } from '../src/terrain/presets.ts';
import { cutAngle, landmarkById, resection, sightings, type Sighting } from '../src/terrain/orientation.ts';
import { formatGridRef } from '../src/terrain/gridref.ts';
import { azimuth, dist, norm360, type Pt } from '../src/terrain/geo.ts';

const args = process.argv.slice(2);
const name = args[0] ?? 'ridges';
if (!isPreset(name)) {
  console.error(`unknown preset ${name}; presets: ${Object.keys(PRESETS).join(', ')}`);
  process.exit(1);
}
const m = buildMap(PRESETS[name]);
const r1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);

const show = (at: Pt) => {
  const g = m.toGrid(at);
  console.log(`\n## ${name} from map (${at[0]}, ${at[1]}) · ref ${formatGridRef(g, 4)} | ${formatGridRef(g, 5)} · ground ${r1(m.terrain.at(at[0], at[1]))} m`);
  for (const s of sightings(m, at)) {
    console.log(
      `  ${s.visible ? 'SEEN  ' : 'hidden'} ${s.landmark.id.padEnd(13)} ${s.landmark.label.padEnd(22)} grid ${r1(s.gridAz).padStart(5)}°  mag ${r1(s.magAz).padStart(5)}°  ${String(Math.round(s.distance)).padStart(5)} m  vertical ${r1(s.elevation)}°`,
    );
  }
};

if (args.includes('--search')) {
  const good = new Set(['antenna', 'watertower', 'trig', 'village', 'ruin', 'building']);
  const out: { at: Pt; cut: number; trip: Sighting[] }[] = [];
  for (let x = 500; x <= m.terrain.width - 500; x += 250)
    for (let y = 500; y <= m.terrain.height - 500; y += 250) {
      const ss = sightings(m, [x, y]).filter((s) => s.visible && good.has(s.landmark.kind) && s.distance > 400 && s.distance < 3500);
      let best = 0;
      let trip: Sighting[] = [];
      for (let i = 0; i < ss.length; i++)
        for (let j = i + 1; j < ss.length; j++)
          for (let k = j + 1; k < ss.length; k++) {
            const c = Math.min(cutAngle(ss[i].gridAz, ss[j].gridAz), cutAngle(ss[i].gridAz, ss[k].gridAz), cutAngle(ss[j].gridAz, ss[k].gridAz));
            if (c > best) [best, trip] = [c, [ss[i], ss[j], ss[k]]];
          }
      if (best >= 35) out.push({ at: [x, y], cut: best, trip });
    }
  out.sort((a, b) => b.cut - a.cut);
  for (const r of out.slice(0, 30))
    console.log(`(${r.at}) worst cut ${Math.round(r.cut)}°: ${r.trip.map((s) => `${s.landmark.id} ${r1(s.gridAz)}° ${Math.round(s.distance)} m`).join(' · ')}`);
  process.exit(0);
}

const ri = args.indexOf('--resect');
const nums = (ri < 0 ? args.slice(1) : args.slice(1, ri)).map(Number);
for (let i = 0; i + 1 < nums.length; i += 2) show([nums[i], nums[i + 1]]);

if (ri >= 0) {
  const at: Pt = [nums[0], nums[1]];
  const ids = args.slice(ri + 1);
  const lms = ids.map((id) => {
    const l = landmarkById(m, id);
    if (!l) throw new Error(`no landmark ${id}`);
    return l;
  });
  const exact = lms.map((l) => ({ landmark: l.at, magAz: norm360(azimuth(at, l.at) - 5) }));
  console.log(`\n## resection from (${at}) on ${ids.join(', ')}`);
  for (let i = 0; i < lms.length; i++) {
    const g = azimuth(at, lms[i].at);
    console.log(`  ${lms[i].label}: bearing grid ${r1(g)}° mag ${r1(norm360(g - 5))}° · back (grid) ${r1(norm360(g + 180))}°`);
  }
  for (let i = 0; i < lms.length; i++) for (let j = i + 1; j < lms.length; j++) console.log(`  cut ${lms[i].id}/${lms[j].id}: ${r1(cutAngle(azimuth(at, lms[i].at), azimuth(at, lms[j].at)))}°`);
  const f = resection(exact);
  console.log(`  exact fix ${f.at?.map(Math.round)} (error ${r1(f.at ? dist(f.at, at) : NaN)} m)`);
  const off = exact.map((b, i) => (i === exact.length - 1 ? { ...b, magAz: norm360(b.magAz + 2) } : b));
  const f2 = resection(off);
  console.log(`  last bearing read 2° high: fix ${f2.at?.map(Math.round)}, ${r1(f2.at ? dist(f2.at, at) : NaN)} m from the truth, triangle ${Math.round(f2.spread)} m`);
}
