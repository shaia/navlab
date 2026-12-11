/**
 * Phone facts on a generated map, for writing lesson 10.2 (the phone on a hike): where the course's simplified model gives
 * coverage, which stretches of a route have none, what an offline rectangle covers, a battery plan on numbers the reader
 * would enter, a recorded track and the location message. Every number a lesson, question or workbook problem of lesson
 * 10.2 quotes from the figures comes from here (or from src/terrain/phone.ts in a test). The coverage is a COURSE MODEL
 * (range and line of sight to one antenna; constants at the top of src/terrain/phone.ts), not a network. There is no
 * default drain: every battery number below is an input the command line states.
 *
 *   npx tsx scripts/phone-facts.ts hills coverage                         # share of the sheet, the antenna, the range
 *   npx tsx scripts/phone-facts.ts hills coverage village-1 trig 2000 900 # coverage at points (and why not)
 *   npx tsx scripts/phone-facts.ts hills along village-1 trig             # stretches with and without coverage
 *   npx tsx scripts/phone-facts.ts hills along village-1 @road-1 peak-9   # a leg along a way (@id before its end point)
 *   npx tsx scripts/phone-facts.ts hills offline 800 300 4200 2800 village-1 trig   # a rectangle (x0 y0 x1 y1) and a route
 *   npx tsx scripts/phone-facts.ts hills battery 100 10 5 20              # start %, drain %/h, hours, reserve % [--bank P] [--low D H]
 *   npx tsx scripts/phone-facts.ts hills track village-1 trig --every 100 # recorded track of a route
 *   npx tsx scripts/phone-facts.ts hills share trig 600                   # the message at a point, at a time (minutes after midnight)
 *
 * A point is a landmark id (village-1, trig, peak-9, antenna …) or an x y pair (metres from the sheet's SW corner).
 */

import { buildMap } from "../src/terrain/map.ts";
import { PRESETS, isPreset } from "../src/terrain/presets.ts";
import { landmarkById } from "../src/terrain/orientation.ts";
import { formatGridRef } from "../src/terrain/gridref.ts";
import { clock, routeFacts, type RoutePlan } from "../src/terrain/route.ts";
import { pathLength, type Pt } from "../src/terrain/geo.ts";
import {
  COVERAGE_RANGE_M,
  MAST_HEIGHT_M,
  OFFLINE_MARGIN_M,
  PHONE_HEIGHT_M,
  antennaOf,
  batteryInputProblem,
  batteryPlan,
  coverageAlong,
  coverageAt,
  coverageGrid,
  offlineCovers,
  recordTrack,
  rectAreaKm2,
  rectOf,
  shareMessage,
  tileState,
  gpsFix,
  type BatteryInput,
} from "../src/terrain/phone.ts";

const args = process.argv.slice(2);
const name = args.shift() ?? "hills";
if (!isPreset(name)) {
  console.error(`unknown preset ${name}; presets: ${Object.keys(PRESETS).join(", ")}`);
  process.exit(1);
}
const m = buildMap(PRESETS[name]);
const cmd = args.shift() ?? "";

let bank: number | undefined;
let low: { drain: number; hours: number } | undefined;
let every = 50;
const rest: string[] = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--bank") bank = Number(args[++i]);
  else if (a === "--low") low = { drain: Number(args[++i]), hours: Number(args[++i]) };
  else if (a === "--every") every = Number(args[++i]);
  else rest.push(a);
}
let cursor = 0;
const next = () => rest[cursor++];
const num = () => Number(next());
const more = () => cursor < rest.length;
const point = (): Pt => {
  const t = next();
  if (/^-?\d/.test(t)) return [Number(t), num()];
  const l = landmarkById(m, t);
  if (!l) {
    console.error(`unknown landmark ${t}`);
    process.exit(1);
  }
  return l.at;
};
/** points, with "@way" before a point meaning: the leg that ends at it follows that way */
const route = (): RoutePlan => {
  const points: Pt[] = [];
  const follow: (string | null)[] = [];
  let pending: string | null = null;
  while (more()) {
    if (rest[cursor].startsWith("@")) {
      pending = next().slice(1);
      continue;
    }
    points.push(point());
    if (points.length > 1) follow.push(pending);
    pending = null;
  }
  return { points, follow };
};

const r0 = (x: number) => String(Math.round(x));
const r1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);
const ref = (p: Pt) => formatGridRef(m.toGrid(p), 4);
const pt = (p: Pt) => `(${r0(p[0])}, ${r0(p[1])}) ref ${ref(p)}`;

const a = antennaOf(m);
console.log(
  `# ${name}: antenna ${a ? `${a.id} at ${pt(a.at)}, ground ${r0(a.z)} m` : "none"}; mast ${MAST_HEIGHT_M} m, phone ${PHONE_HEIGHT_M} m, range ${COVERAGE_RANGE_M} m (course model)`,
);

if (cmd === "coverage") {
  const g = coverageGrid(m);
  console.log(`covered share of the sheet (${g.step} m cells): ${r1(g.share * 100)} %`);
  while (more()) {
    const p = point();
    const c = coverageAt(m, p);
    console.log(`  ${pt(p)}: ${c.covered ? "COVERED" : `no coverage (${c.reason})`}, ${r0(c.distance)} m from the antenna, tiles ${tileState(m, p, null)}`);
  }
} else if (cmd === "along") {
  const plan = route();
  const f = routeFacts(m, plan);
  f.legs.forEach((l, i) => {
    const c = coverageAlong(m, l.path);
    console.log(
      `\nLEG ${i + 1}: ${pt(l.from)} -> ${pt(l.to)}${l.follow ? ` along ${l.follow}` : ""}: ${r0(l.length)} m, ${r1(l.minutes)} min; covered ${r0(c.coveredM)} m (${r1(c.share * 100)} %), without ${r0(c.uncoveredM)} m, longest gap ${r0(c.longestGapM)} m`,
    );
    console.log(`  ${c.stretches.map((s) => `${r0(s.from)}-${r0(s.to)} ${s.covered ? "on" : "OFF"}`).join(" | ")}`);
  });
  const all = f.legs.flatMap((l) => l.path);
  const whole = coverageAlong(m, all);
  console.log(`\nROUTE: ${r0(f.length)} m, ${r1(f.minutes)} min (${clock(f.minutes)} after a 00:00 start); covered ${r0(whole.coveredM)} m (${r1(whole.share * 100)} %), without ${r0(whole.uncoveredM)} m, longest gap ${r0(whole.longestGapM)} m`);
} else if (cmd === "offline") {
  const rect = rectOf([num(), num()], [num(), num()]);
  const plan = route();
  const f = routeFacts(m, plan);
  const path = f.legs.flatMap((l) => l.path);
  const c = offlineCovers(rect, path);
  console.log(`rectangle ${r0(rect.x0)},${r0(rect.y0)} to ${r0(rect.x1)},${r0(rect.y1)}: ${r1(rectAreaKm2(rect))} km²; margin ${OFFLINE_MARGIN_M} m`);
  console.log(`route ${r0(pathLength(path))} m: ${c.covers ? "COVERED" : `NOT covered: ${r0(c.outsideM)} m outside, worst ${r0(c.worstM)} m beyond the margin`}`);
  const whole = coverageAlong(m, path);
  let blank = 0;
  const step = 10;
  for (let s = 0; s < whole.length; s += step) {
    const p = recordTrack(path, step)[Math.floor(s / step)];
    if (p && tileState(m, p, rect) === "none") blank += step;
  }
  console.log(`  blank map (no coverage and outside the download) along ${r0(blank)} m of the route`);
} else if (cmd === "battery") {
  const input: BatteryInput = { startPct: num(), drainPctPerHour: num(), hours: num(), reservePct: num(), bankPct: bank, lowDrainPctPerHour: low?.drain, lowHours: low?.hours };
  const problem = batteryInputProblem(input);
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
  const p = batteryPlan(input);
  console.log(`input ${JSON.stringify(input)}  (the numbers are inputs, not facts about a phone)`);
  console.log(`budget ${r1(p.budgetPct)} %, used ${r1(p.usedPct)} % over ${r1(input.hours)} h (average ${r1(p.averageDrain)} %/h)`);
  console.log(`end ${r1(p.endPct)} %, margin over the reserve ${r1(p.marginPct)} %: ${p.stays ? "STAYS at or above the reserve" : "FALLS below the reserve"}; hours available ${Number.isFinite(p.hoursAvailable) ? r1(p.hoursAvailable) : "unlimited"}${p.diesAfterHours !== null ? `; THE PHONE DIES after ${r1(p.diesAfterHours)} h` : ""}`);
} else if (cmd === "track") {
  const plan = route();
  const f = routeFacts(m, plan);
  const path = f.legs.flatMap((l) => l.path);
  const t = recordTrack(path, every);
  console.log(`route ${r0(pathLength(path))} m; a point every ${every} m: ${t.length} points, track length ${r0(pathLength(t))} m (${r1(pathLength(path) - pathLength(t))} m shorter)`);
} else if (cmd === "share") {
  const p = point();
  const minutes = num();
  const s = shareMessage(m, p, minutes);
  const c = coverageAt(m, p);
  console.log(`${pt(p)} at ${clock(minutes)}: coverage ${c.covered ? "yes" : `no (${c.reason})`}`);
  console.log(`  "${s.text}"`);
  const fix = gpsFix();
  console.log(`  GPS: ${fix.hasFix ? `±${fix.errorMetres} m` : fix.statusHe} (lesson 3.5 model, ${6} satellites, open sky)`);
} else {
  console.error("commands: coverage, along, offline, battery, track, share (see the header)");
  process.exit(1);
}
