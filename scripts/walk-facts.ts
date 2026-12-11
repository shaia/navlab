/**
 * Walk facts on a generated map, for writing chapter 7 (navigating in the field with the map): simulate a leg, a route, a
 * bearing, a box detour, a wadi, ridge or contour walk or a relocation, and print the track summary, the count, the
 * errors and the events. Every number a lesson, question or workbook problem of chapter 7 quotes comes from here (or
 * from src/terrain/walk.ts in a test), never from guessing. Lessons say "in the simulation": the behaviour is a COURSE
 * MODEL (constants at the top of src/terrain/walk.ts).
 *
 *   npx tsx scripts/walk-facts.ts hills leg village-1 trig --method marks --seed 3
 *   npx tsx scripts/walk-facts.ts hills leg village-1 trig --method glance --bias 4 --many 20     # median over seeds 1..20
 *   npx tsx scripts/walk-facts.ts hills route village-1 peak-9 spring-1 trig --night --visibility 800
 *   npx tsx scripts/walk-facts.ts hills bearing village-1 48.3 1000 --method marks               # magnetic azimuth, distance
 *   npx tsx scripts/walk-facts.ts hills box peak-9 100 right 25 40 20                            # magnetic az, side, out, forward, back (paces)
 *   npx tsx scripts/walk-facts.ts hills markdetour 1800 1200 90 right 2100 1100 2300 1100 2300 1300 2100 1300
 *   npx tsx scripts/walk-facts.ts hills wadi 4575 1175 wadi-39 down 900
 *   npx tsx scripts/walk-facts.ts hills ridge peak-1 180 700                                    # grid azimuth hint, distance
 *   npx tsx scripts/walk-facts.ts hills contour 3425 1250 90 600 --hold 5                       # --hold inf: no checking
 *   npx tsx scripts/walk-facts.ts hills relocate peak-9 120                                     # magnetic azimuth
 *   npx tsx scripts/walk-facts.ts hills pace trig 45                                            # grid azimuth: the pace length there
 *   npx tsx scripts/walk-facts.ts hills steep 1900 1200 2500 1200 50                            # threshold degrees
 *
 * A point is a landmark id (village-1, trig, peak-9, spring-1 …) or an x y pair (metres from the sheet's SW corner).
 * Options: --method glance|marks (default marks) --seed N (default 1) --bias DEG --night --visibility M --pp N
 * (double paces per 100 m, default 65) --correct (the walker corrects the pace for the terrain) --many N
 * (leg/bearing: statistics over seeds 1..N) --kinds crossing,landmark,crest,dip (events checked) --noticed M,M,…
 */

import { buildMap } from "../src/terrain/map.ts";
import { PRESETS, isPreset } from "../src/terrain/presets.ts";
import { landmarkById } from "../src/terrain/orientation.ts";
import { formatGridRef } from "../src/terrain/gridref.ts";
import { legFacts, type RoutePlan } from "../src/terrain/route.ts";
import { magneticToGrid } from "../src/terrain/compass.ts";
import type { Pt } from "../src/terrain/geo.ts";
import {
  boxDetour,
  checkTracking,
  contourWalk,
  debrief,
  expectedEvents,
  followRidge,
  followWadi,
  markDetour,
  paceLength,
  relocateToCatch,
  steepOnLine,
  walkBearing,
  walkLeg,
  walkRoute,
  type EventKind,
  type ReliefWalk,
  type WalkOpts,
  type WalkResult,
} from "../src/terrain/walk.ts";

const args = process.argv.slice(2);
const name = args.shift() ?? "hills";
if (!isPreset(name)) {
  console.error(
    `unknown preset ${name}; presets: ${Object.keys(PRESETS).join(", ")}`,
  );
  process.exit(1);
}
const m = buildMap(PRESETS[name]);
const cmd = args.shift() ?? "";

// options first, so that points can be read in order
const opts: WalkOpts = { method: "marks", seed: 1 };
let many = 0;
let kinds: EventKind[] | undefined;
let noticed: (number | null)[] = [];
let hold = 5;
const rest: string[] = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--method") opts.method = args[++i] as "glance" | "marks";
  else if (a === "--seed") opts.seed = Number(args[++i]);
  else if (a === "--bias") opts.biasDeg = Number(args[++i]);
  else if (a === "--night") opts.night = true;
  else if (a === "--visibility") opts.visibility = Number(args[++i]);
  else if (a === "--pp") opts.pacesPer100m = Number(args[++i]);
  else if (a === "--correct") opts.correctPace = true;
  else if (a === "--many") many = Number(args[++i]);
  else if (a === "--kinds") kinds = args[++i].split(",") as EventKind[];
  else if (a === "--noticed")
    noticed = args[++i].split(",").map((x) => (x === "-" ? null : Number(x)));
  else if (a === "--hold") {
    const v = args[++i];
    hold = v === "inf" ? Infinity : Number(v);
  } else rest.push(a);
}
let cursor = 0;
const next = () => rest[cursor++];
const num = () => Number(next());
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

const r0 = (x: number) => String(Math.round(x));
const r1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);
const ref = (p: Pt) => formatGridRef(m.toGrid(p), 4);
const pt = (p: Pt) => `(${r0(p[0])}, ${r0(p[1])}) ref ${ref(p)}`;
const median = (xs: number[]) =>
  [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

const head = `# ${name}: method ${opts.method}, seed ${opts.seed}, bias ${opts.biasDeg ?? 0}°, ${opts.night ? "night" : "day"}, visibility ${opts.visibility ?? 25000} m, ${opts.pacesPer100m ?? 65} paces/100 m${opts.correctPace ? ", pace corrected for the terrain" : ""}`;
console.log(head);

function printWalk(w: WalkResult, label: string) {
  console.log(`\n${label}`);
  console.log(
    `  intended ${r0(w.intendedLength)} m on grid ${r1(w.gridAz)}° (magnetic ${r1((((w.gridAz - 5) % 360) + 360) % 360)}°) from ${pt(w.start)}`,
  );
  console.log(
    `  counted ${w.pacesCounted} double paces -> estimated ${r0(w.distanceEstimated)} m; true ${r0(w.trueDistance)} m (estimate − true ${r0(w.distanceError)} m)`,
  );
  console.log(
    `  end ${pt(w.end)}: lateral ${r1(w.lateral)} m (+ right), max lateral ${r1(w.maxLateral)} m, ${r0(w.endError)} m from the intended end`,
  );
  console.log(
    `  time ${r1(w.minutes)} min, ${w.marks.length} marks${w.blocked ? `, BLOCKED (${w.blocked.kind}) at ${r0(w.blocked.s)} m` : ""}${w.caught ? `, CAUGHT ${w.caught.feature} at ${r0(w.caught.s)} m angle ${r0(w.caught.angle)}°` : ""}`,
  );
  const bd = w.breakdown.map(
    (b) =>
      `${r0(b.fromS)}-${r0(b.toS)}: ${r1(b.paces)}p f${b.factor.toFixed(2)} slope ${r1(b.slopeDeg)}°${b.wood > 0.3 ? " wood" : ""}${b.orchard > 0.3 ? " orchard" : ""}`,
  );
  console.log(`  per ${100} m: ${bd.join(" | ")}`);
}

function printRelief(w: ReliefWalk, label: string) {
  console.log(`\n${label}`);
  console.log(
    `  start ${pt(w.start)} h ${r1(w.heights[0])} -> end ${pt(w.end)} h ${r1(w.heights[w.heights.length - 1])}`,
  );
  console.log(
    `  walked ${r0(w.trueDistance)} m${w.ended ? " (ENDED short)" : ""}, ${r1(w.minutes)} min, ${w.pacesCounted} paces; height loss ${r1(w.heightLoss)} m, max height deviation ${r1(w.maxHeightDev)} m; off the line: max ${r1(w.maxOff)} m, mean ${r1(w.meanOff)} m${w.reaches ? `; reaches ${w.reaches.join(" > ")}` : ""}`,
  );
}

if (cmd === "leg" || cmd === "bearing") {
  let from: Pt;
  let magAz: number;
  let distance: number;
  let leg: { from: Pt; to: Pt } | null = null;
  if (cmd === "leg") {
    from = point();
    const to = point();
    const f = legFacts(m, { from, to });
    leg = { from, to };
    magAz = f.magAz;
    distance = f.air;
    console.log(
      `\nLEG ${pt(from)} -> ${pt(to)}: magnetic ${r1(f.magAz)}°, ${r0(f.air)} m, climb ${f.climb} m`,
    );
  } else {
    from = point();
    magAz = num();
    distance = num();
  }
  if (many > 0) {
    for (const method of ["glance", "marks"] as const) {
      const lat: number[] = [];
      const err: number[] = [];
      for (let s = 1; s <= many; s++) {
        const w = walkBearing(
          m,
          from,
          magAz,
          { distance },
          { ...opts, method, seed: s },
        );
        lat.push(Math.abs(w.lateral));
        err.push(w.endError);
      }
      console.log(
        `  ${method} over seeds 1..${many}: median |lateral| ${r1(median(lat))} m, worst ${r1(Math.max(...lat))} m, median end error ${r1(median(err))} m`,
      );
    }
  } else {
    const w = leg
      ? walkLeg(m, leg, opts)
      : walkBearing(m, from, magAz, { distance }, opts);
    printWalk(w, `WALK (${opts.method})`);
    if (leg) {
      console.log("\nEXPECTED EVENTS (map distance):");
      for (const e of expectedEvents(m, leg))
        console.log(
          `  ${r0(e.d)} m  ${e.kind}  ${e.label}${e.feature ? ` [${e.feature}]` : ""}${e.landmark ? ` [${e.landmark}, ${r0(Math.abs(e.lateral ?? 0))} m ${(e.lateral ?? 0) > 0 ? "right" : "left"}]` : ""}`,
        );
      const c = checkTracking(m, leg, w, { kinds });
      console.log("\nTRACKING (distances by the walker's estimate):");
      for (const s of c.statuses)
        console.log(
          `  ${s.status.padEnd(8)} ${r0(s.event.d)} m ${s.event.label}${s.actualEst !== undefined ? ` (at ${r0(s.actualEst)})` : ""}`,
        );
      for (const u of c.unexpected)
        console.log(
          `  UNEXPECTED crossing of ${u.feature} at ${r0(u.noticeAt)} m, ${r0(u.offPath)} m off the planned path`,
        );
      console.log(
        c.first
          ? `  FIRST SIGN: ${c.first.kind}${c.first.event ? ` "${c.first.event.label}" (expected ${r0(c.first.event.d)} m)` : ` ${c.first.feature}`} noticeable at ${r0(c.first.noticeAt)} m, ${r0(c.first.offPath)} m off the planned path, at ${pt(c.first.position)}`
          : "  no event missed, nothing unexpected",
      );
    }
  }
} else if (cmd === "route") {
  const pts: Pt[] = [];
  while (cursor < rest.length) pts.push(point());
  const plan: RoutePlan = { points: pts, follow: pts.slice(1).map(() => null) };
  const rw = walkRoute(m, plan, opts);
  rw.legs.forEach((w, i) => printWalk(w, `LEG ${i + 1}`));
  const d = debrief(m, plan, rw.legs, { noticed });
  console.log("\nDEBRIEF");
  for (const l of d.legs) {
    console.log(
      `  leg ${l.leg}: planned ${r0(l.plannedLength)} m ${r1(l.plannedMinutes)} min | walked ${r0(l.walkedLength)} m ${r1(l.walkedMinutes)} min, estimated ${r0(l.estimatedLength)} m | lateral at end ${r1(l.lateralEnd)} m, ${r0(l.endError)} m from the waypoint | left the ${50} m corridor ${l.leftCorridor ? `at ${r0(l.leftCorridor.s)} m` : "never"}${l.noticedAt !== null ? `; noticed at ${r0(l.noticedAt)} m${l.lateBy !== null ? ` (${r0(l.lateBy)} m after leaving)` : ""}` : ""}`,
    );
  }
  console.log(
    `  total: planned ${r0(d.plannedLength)} m ${r1(d.plannedMinutes)} min, walked ${r0(d.walkedLength)} m ${r1(d.walkedMinutes)} min`,
  );
} else if (cmd === "box") {
  const at = point();
  const magAz = num();
  const side = next() as "left" | "right";
  const [out, fwd, back] = [num(), num(), num()];
  const b = boxDetour(m, at, magAz, side, out, fwd, back, opts);
  console.log(
    `\nBOX DETOUR ${side} ${out}/${fwd}/${back} paces from ${pt(at)} on magnetic ${magAz}°`,
  );
  b.legs.forEach((l, i) =>
    console.log(
      `  leg ${i + 1}: heading ${r1(l.heading)}° grid, ${l.paces} paces = ${r1(l.trueM)} m`,
    ),
  );
  console.log(
    `  end ${pt(b.end)}: lateral ${r1(b.lateral)} m (+ right of the line), progress ${r1(b.progress)} m, ${r1(b.minutes)} min`,
  );
} else if (cmd === "markdetour") {
  const at = point();
  const magAz = num();
  const side = next() as "left" | "right";
  const poly: Pt[] = [];
  while (cursor < rest.length) poly.push(point());
  const d = markDetour(m, at, magAz, poly, side, opts);
  console.log(
    `\nMARK DETOUR ${side} from ${pt(at)} on magnetic ${magAz}°: ${d.hit ? "" : "the bearing does not meet the obstacle; "}mark ${pt(d.mark)}`,
  );
  console.log(
    `  walked ${r0(d.trueDistance)} m (${r0(d.extraDistance)} m more than straight), ${d.pacesCounted} paces, ${r1(d.minutes)} min; end lateral ${r1(d.lateral)} m`,
  );
} else if (cmd === "wadi") {
  const at = point();
  const id = next();
  const dir = next() as "down" | "up";
  printRelief(followWadi(m, at, id, dir, num(), opts), `FOLLOW ${id} ${dir}`);
} else if (cmd === "ridge") {
  const at = point();
  const az = num();
  printRelief(
    followRidge(m, at, az, num(), opts),
    `FOLLOW RIDGE from ${pt(at)} toward grid ${az}°`,
  );
} else if (cmd === "contour") {
  const at = point();
  const az = num();
  printRelief(
    contourWalk(m, at, az, num(), { ...opts, holdErr: hold }),
    `CONTOUR WALK from ${pt(at)} toward grid ${az}°, holdErr ${hold} m`,
  );
} else if (cmd === "relocate") {
  const at = point();
  const az = num();
  const r = relocateToCatch(m, at, az, opts);
  console.log(
    `\nRELOCATE from ${pt(at)} on magnetic ${az}° (grid ${r1(magneticToGrid(az))}°)`,
  );
  console.log(
    r.found
      ? `  caught ${r.feature} (${r.kind}) after ${r0(r.s ?? 0)} m at ${pt(r.at!)}, angle ${r0(r.angle ?? 0)}°`
      : `  nothing caught within ${r0(r.walk.trueDistance)} m`,
  );
} else if (cmd === "pace") {
  const at = point();
  const az = num();
  const p = paceLength(m, at, az, opts);
  console.log(
    `\nPACE at ${pt(at)} toward grid ${az}°: ${p.length.toFixed(3)} m (base ${p.base.toFixed(3)}), factor ${p.factor.toFixed(3)}, slope ${r1(p.slopeDeg)}°, ${p.cover}${p.night ? ", night" : ""}`,
  );
} else if (cmd === "steep") {
  const a = point();
  const b = point();
  const th = num();
  const segs = steepOnLine(m, a, b, th);
  console.log(
    `\nSTEEP (>= ${th}°) on the line ${pt(a)} -> ${pt(b)}: ${segs.length} stretches`,
  );
  for (const s of segs)
    console.log(
      `  ${r0(s.d0)}-${r0(s.d1)} m, steepest ${r1(s.maxDeg)}°, at ${pt(s.at0)}`,
    );
} else {
  console.error(
    "commands: leg, route, bearing, box, markdetour, wadi, ridge, contour, relocate, pace, steep (see the header of this file)",
  );
  process.exit(1);
}
