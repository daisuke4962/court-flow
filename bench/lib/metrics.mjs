// How a schedule feels on the floor, besides its length.
//   excess: a division's span minus its own work (time it sits open but idle), summed and max
//   waits:  for each bracket bout, how long each feeding winner waited after their previous bout
export function measure(P, sol) {
  const { inst, D, divTasks, dur, divWork } = P;
  const { start } = sol;
  let makespan = 0;
  for (let t = 0; t < P.T; t++) makespan = Math.max(makespan, start[t] + dur[t]);
  let excessSum = 0, excessMax = 0;
  for (let d = 0; d < D; d++) {
    let s = Infinity, e = 0;
    for (const t of divTasks[d]) { s = Math.min(s, start[t]); e = Math.max(e, start[t] + dur[t]); }
    const x = e - s - divWork[d];
    excessSum += x; excessMax = Math.max(excessMax, x);
  }
  const waits = [];
  for (const t of inst.tasks) for (const [j] of t.deps) waits.push(start[t.id] - (start[j] + dur[j]));
  waits.sort((a, b) => a - b);
  const q = p => (waits.length ? waits[Math.min(waits.length - 1, Math.floor(p * waits.length))] : 0);
  return {
    makespan,
    excessAvg: excessSum / D,
    excessMax,
    waitAvg: waits.length ? waits.reduce((a, b) => a + b, 0) / waits.length : 0,
    waitP95: q(0.95),
    waitMax: waits.length ? waits[waits.length - 1] : 0,
    longWaits: waits.filter(w => w > 3600).length,
  };
}

// The one number every search minimises: the day's length first, then a little for idle divisions
// (keeps divisions together when the length is the same).
export const objective = (makespan, excessAvg) => makespan + 0.1 * excessAvg;

export function score(P, sol) {
  const { D, divTasks, dur, divWork } = P;
  const { start } = sol;
  let makespan = 0, excess = 0;
  for (let d = 0; d < D; d++) {
    let s = Infinity, e = 0;
    for (const t of divTasks[d]) { if (start[t] < s) s = start[t]; const x = start[t] + dur[t]; if (x > e) e = x; }
    excess += e - s - divWork[d];
    if (e > makespan) makespan = e;
  }
  return objective(makespan, excess / D);
}
