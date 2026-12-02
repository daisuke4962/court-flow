// What the schedulers share: the instance turned into flat arrays, plus the rules of the day.
//
// How an athlete entered in two divisions is kept safe ("mode"):
//   division: two divisions that share an athlete never overlap in time, with `cross` seconds between
//             (the research's recommendation: coarse but easy to explain).
//   task:     the spike's rule. A bracket bout holds everyone who could still be in it; a poomsae
//             division holds each athlete only for their own turn. Bouts of different divisions that
//             share a possible athlete keep `cross` seconds apart.
//   none:     no cross-division rule at all. Unsafe; only measures what the rules cost.
// Inside a division, bracket order and rest come from the bracket edges, and round robin bouts keep
// `rest` seconds between an athlete's bouts.
export const INF = 2 ** 30;

export function prepare(inst) {
  const T = inst.tasks.length, D = inst.divisions.length, C = inst.courts.length;
  const div = Int32Array.from(inst.tasks, t => t.div);
  const dur = Int32Array.from(inst.tasks, t => t.dur);
  const isK = Uint8Array.from(inst.tasks, t => (t.kind === 'K' ? 1 : 0));
  const round = Int32Array.from(inst.tasks, t => t.round);
  const deps = inst.tasks.map(t => t.deps);
  const succ = Array.from({ length: T }, () => []);
  inst.tasks.forEach((t, i) => t.deps.forEach(([j, lag]) => succ[j].push([i, lag])));
  const divTasks = Array.from({ length: D }, () => []);
  inst.tasks.forEach((t, i) => divTasks[t.div].push(i));
  const divWork = divTasks.map(ts => ts.reduce((s, i) => s + dur[i], 0));
  const divKind = inst.divisions.map(d => d.kind);
  const rr = Uint8Array.from(inst.divisions, d => (d.rr ? 1 : 0));
  const age = Int32Array.from(inst.divisions, d => d.age);
  // occupancy per task: [athlete, offset, length]
  const occ = inst.tasks.map(t => (t.kind === 'P'
    ? t.athletes.map((a, i) => [a, i * t.per, t.per])
    : t.athletes.map(a => [a, 0, t.dur])));
  // divisions that share an athlete
  const byAthlete = new Map();
  inst.divisions.forEach((d, i) => d.members.forEach(a => { if (!byAthlete.has(a)) byAthlete.set(a, []); byAthlete.get(a).push(i); }));
  const conf = Array.from({ length: D }, () => new Set());
  for (const ds of byAthlete.values()) for (const x of ds) for (const y of ds) if (x !== y) conf[x].add(y);
  const conflicts = conf.map(s => [...s]);
  const eligible = inst.divisions.map(d => inst.courts.map((k, c) => (k.includes(d.kind) ? c : -1)).filter(c => c >= 0));
  // the longest chain inside a division alone on a court (a lower bound on how long it takes)
  const divAlone = divTasks.map((ts, d) => aloneBound(inst, ts, dur, d));
  return { inst, T, D, C, div, dur, isK, round, deps, succ, divTasks, divWork, divKind, rr, age, occ, conflicts, eligible, divAlone, byAthlete };
}

// The least time a division can take on one court by itself.
// Bracket: all bouts in a row, and the final waits `rest` after the last semifinal (every other bout is
// below one of the semifinals, so the last bout before the final is a semifinal). Also the rounds in a
// chain. Round robin of 3: every two bouts share an athlete, so each gap needs rest.
function aloneBound(inst, ts, dur, d) {
  const dv = inst.divisions[d];
  const work = ts.reduce((s, i) => s + dur[i], 0);
  if (dv.kind === 'P') return work;
  const rest = inst.params.rest;
  if (dv.rr) return dv.members.length === 3 ? work + 2 * rest : work;
  const rounds = Math.max(...ts.map(i => inst.tasks[i].round));
  if (rounds < 2) return work;
  const d0 = dur[ts[0]];
  return Math.max(work + rest, rounds * d0 + (rounds - 1) * rest);
}
