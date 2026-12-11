/**
 * Group facts on a generated map, for writing lesson 10.4 (leading a group): the junctions of a path, a group walked along
 * it under the figure's toggles, the length of the column over time, who is at risk at a junction, and the straggler scene
 * with where and when a walker is separated and when a head count would show it. Every number a lesson, question or
 * workbook problem of 10.4 quotes from the figure comes from here (or from src/terrain/group.ts in a test). The group is a
 * COURSE MODEL (constants at the top of src/terrain/group.ts): it illustrates a mechanism, it is not a procedure. "Pace of
 * the slowest" is the course's illustration, not an Israeli rule.
 *
 *   npx tsx scripts/group-facts.ts hills junctions village-1 trig               # the junctions of a path (a route's points)
 *   npx tsx scripts/group-facts.ts hills run village-1 trig --pace own          # one run: column length, at risk, counts
 *   npx tsx scripts/group-facts.ts hills run village-1 trig --pace slowest --wait --sweep
 *   npx tsx scripts/group-facts.ts hills run village-1 @path-1 trig --seed 4 --speeds 1.2,1,1,1,1,1,0.7,1
 *   npx tsx scripts/group-facts.ts hills straggler village-1 trig --count 30    # one slow walker, no waiting, no sweep
 *   npx tsx scripts/group-facts.ts hills series village-1 trig --pace own --every 10     # column length every 10 minutes
 *
 * A point is a landmark id (village-1, trig, peak-9 …) or an x y pair (metres from the sheet's SW corner); "@way" before a
 * point makes the leg that ends at it follow that way. Options: --pace own|slowest, --wait (waitAtJunctions), --sweep,
 * --walkers N (default 8), --seed N, --count MIN (head count every MIN minutes, default 60), --speeds f,f,… (fractions of
 * Naismith's pace per walker), --slow I,F (walker I at fraction F), --every MIN (series).
 */

import { buildMap } from "../src/terrain/map.ts";
import { PRESETS, isPreset } from "../src/terrain/presets.ts";
import { landmarkById } from "../src/terrain/orientation.ts";
import { formatGridRef } from "../src/terrain/gridref.ts";
import { clock, routeFacts, type RoutePlan } from "../src/terrain/route.ts";
import { pathLength, type Pt } from "../src/terrain/geo.ts";
import { columnLength, frameAt, gaps, groupJunctions, runStats, simulateGroup, stragglerScene, type GroupOpts, type GroupRun } from "../src/terrain/group.ts";

const args = process.argv.slice(2);
const name = args.shift() ?? "hills";
if (!isPreset(name)) {
  console.error(`unknown preset ${name}; presets: ${Object.keys(PRESETS).join(", ")}`);
  process.exit(1);
}
const m = buildMap(PRESETS[name]);
const cmd = args.shift() ?? "";

const opts: GroupOpts = {};
let every = 10;
const rest: string[] = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--pace") opts.pace = args[++i] as "own" | "slowest";
  else if (a === "--wait") opts.waitAtJunctions = true;
  else if (a === "--sweep") opts.sweep = true;
  else if (a === "--walkers") opts.walkers = Number(args[++i]);
  else if (a === "--seed") opts.seed = Number(args[++i]);
  else if (a === "--count") opts.countEveryMin = Number(args[++i]);
  else if (a === "--speeds") opts.speeds = args[++i].split(",").map(Number);
  else if (a === "--slow") {
    const [i0, f0] = args[++i].split(",").map(Number);
    opts.slow = { index: i0, frac: f0 };
  } else if (a === "--every") every = Number(args[++i]);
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

const plan = route();
const path = routeFacts(m, plan).legs.flatMap((l) => l.path);
console.log(`# ${name}: path ${r0(pathLength(path))} m from ${pt(path[0])} to ${pt(path[path.length - 1])}`);

function describe(run: GroupRun) {
  const o = run.opts;
  console.log(`walkers ${o.walkers}, pace ${o.pace}, sweep ${o.sweep}, wait at junctions ${o.waitAtJunctions}, count every ${o.countEveryMin} min`);
  console.log(`speed fractions: ${run.walkers.map((w) => `${w.index}${w.role === "leader" ? "L" : w.role === "sweep" ? "S" : ""}=${w.speedFrac.toFixed(2)}`).join(" ")}`);
  const st = runStats(run);
  console.log(`run ${r1(st.minutes)} min${run.finishedAt === null ? " (HIT THE LIMIT)" : ""}; column: max ${r0(st.maxColumnM)} m at ${r1(st.maxColumnAt)} min, mean ${r0(st.meanColumnM)} m; largest gap ${r0(st.maxGapM)} m; at risk ${st.atRisk}`);
  for (const a of run.atRisk) console.log(`  AT RISK walker ${a.walker} at junction ${a.junction} (${pt(a.at)}, ${r0(a.s)} m along) t ${r1(a.t)} min, nearest walker ahead ${Number.isFinite(a.nearestAhead) ? r0(a.nearestAhead) + " m" : "none"}`);
  for (const c of run.counts) console.log(`  count ${c.kind} at ${r1(c.t)} min: ${c.present}/${c.expected}${c.missing.length ? ` missing ${c.missing.join(",")}` : ""}`);
  const s = run.stray;
  if (s) {
    console.log(`STRAY walker ${s.walker}: left the route at junction ${s.junction}, ${pt(s.at)}, ${r0(s.s)} m along, t ${r1(s.t)} min`);
    console.log(`  last seen ${r1(s.lastSeen.t)} min at ${pt(s.lastSeen.at)}${s.lastSeen.by !== null ? ` by walker ${s.lastSeen.by}` : ""}`);
    console.log(s.revealed ? `  revealed by the ${s.revealed.kind} count at ${r1(s.revealed.t)} min, ${r1(s.revealed.minutesAfter)} min after, ${r0(s.revealed.metresFromJunction)} m from the junction along the branch` : "  no head count before the run ends");
  }
}

if (cmd === "junctions") {
  const js = groupJunctions(m, path);
  console.log(`${js.length} junctions`);
  js.forEach((j, i) => console.log(`  ${i}: ${r0(j.s)} m along ${pt(j.at)}: ${j.feature} (${j.kind}), ${j.branches.length} branch(es), wrong branch ${r0(pathLength(j.wrong))} m long`));
} else if (cmd === "run") {
  const run = simulateGroup(m, path, opts);
  describe(run);
  const js = run.junctions;
  console.log(`junctions: ${js.map((j, i) => `${i}@${r0(j.s)}`).join(" ")}`);
} else if (cmd === "straggler") {
  describe(stragglerScene(m, path, opts));
} else if (cmd === "series") {
  const run = simulateGroup(m, path, opts);
  describe(run);
  const end = run.frames[run.frames.length - 1].t;
  for (let t = 0; t <= end + 1e-9; t += every) {
    const f = frameAt(run, t);
    console.log(`  ${String(r1(t)).padStart(6)} min  leader ${r0(f.arcs[0]).padStart(5)} m  column ${r0(columnLength(f)).padStart(4)} m  gaps ${gaps(f).map(r0).join(" ")}${f.waiting ? "  (leader waiting)" : ""}`);
  }
} else {
  console.error("commands: junctions, run, straggler, series (see the header)");
  process.exit(1);
}
void clock;
