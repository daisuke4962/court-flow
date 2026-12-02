// Lower bounds on the day's length: no plan can finish earlier. Four kinds (research report):
//   load:    total work spread perfectly over the courts that can take it
//   chain:   the longest single division alone on a court (bracket rounds, rests)
//   athlete: an athlete's divisions one after another (depends on the safety mode)
//   binpack: divisions stay on one court, so the least possible busiest-court load (bin packing, exact
//            up to a node limit; an unproven capacity is not claimed)
// For "poomsae first venue-wide", the poomsae phase, the switch and the kyorugi phase add up.
export function lowerBounds(P, mode) {
  const { inst, D, divWork, divKind, divAlone, eligible, conflicts } = P;
  const { sw, cross } = inst.params;
  const C = inst.courts.length;
  const divs = kind => [...Array(D).keys()].filter(d => !kind || divKind[d] === kind);
  const courtsFor = kind => inst.courts.map((k, c) => (k.includes(kind) ? c : -1)).filter(c => c >= 0);

  const loadOf = (ds, nCourts) => Math.ceil(ds.reduce((s, d) => s + divWork[d], 0) / nCourts);
  const chainOf = ds => Math.max(0, ...ds.map(d => divAlone[d]));
  const phase = (ds, kind) => {
    if (!ds.length) return { load: 0, chain: 0, binpack: 0 };
    const cs = kind ? courtsFor(kind) : [...Array(C).keys()];
    return { load: loadOf(ds, cs.length), chain: chainOf(ds), binpack: binpack(ds.map(d => ({ w: divWork[d], ok: eligible[d] })), C, inst.courts) };
  };

  let parts;
  if (inst.order === 'poomsaeFirst' && divs('P').length && divs('K').length) {
    const p = phase(divs('P'), 'P'), k = phase(divs('K'), 'K');
    const pMax = Math.max(p.load, p.chain, p.binpack);
    // the kyorugi phase cannot start before the poomsae phase (at least pMax) and the switch
    parts = { load: pMax + sw + k.load, chain: pMax + sw + k.chain, binpack: pMax + sw + k.binpack };
  } else {
    const all = phase(divs(), null);
    const kk = divs('K').length ? Math.ceil(divs('K').reduce((s, d) => s + divWork[d], 0) / courtsFor('K').length) : 0;
    const pp = divs('P').length ? Math.ceil(divs('P').reduce((s, d) => s + divWork[d], 0) / courtsFor('P').length) : 0;
    parts = { load: Math.max(all.load, kk, pp), chain: all.chain, binpack: all.binpack };
  }

  // athlete / conflict bound
  let athlete = 0;
  if (mode === 'division') {
    for (let d = 0; d < D; d++) for (const e of conflicts[d]) athlete = Math.max(athlete, divAlone[d] + cross + divAlone[e]);
  } else if (mode === 'task') {
    athlete = athletePaths(P);
  }
  parts.athlete = athlete;
  parts.best = Math.max(parts.load, parts.chain, parts.binpack, parts.athlete);
  return parts;
}

// An athlete's worst-case path: every bout they could fight in each bracket, with rest between, and
// `cross` between their divisions.
function athletePaths(P) {
  const { inst, byAthlete } = P;
  const { rest, cross } = inst.params;
  const pathLen = new Map();                 // `${div}|${athlete}` -> seconds
  for (const t of inst.tasks) {
    if (t.kind !== 'K') continue;
    for (const a of t.athletes) { const k = `${t.div}|${a}`; const v = pathLen.get(k) || { n: 0, w: 0 }; v.n++; v.w += t.dur; pathLen.set(k, v); }
  }
  let best = 0;
  for (const [a, ds] of byAthlete) {
    if (ds.length < 2) continue;
    let sum = 0;
    for (const d of ds) {
      const dv = inst.divisions[d];
      if (dv.kind === 'P') sum += inst.params.per;
      else { const v = pathLen.get(`${d}|${a}`); if (v) sum += v.w + (v.n - 1) * rest; }
    }
    best = Math.max(best, sum + (ds.length - 1) * cross);
  }
  return best;
}

// Least possible busiest-court load when each item goes whole to one allowed court.
// Binary search on the capacity; a capacity counts as impossible only when the search proves it.
export function binpack(items, C, kinds, nodeLimit = 200000) {
  if (!items.length) return 0;
  items = [...items].sort((a, b) => b.w - a.w);
  const total = items.reduce((s, x) => s + x.w, 0);
  let lo = Math.max(items[0].w, Math.ceil(total / C));
  let hi = lpt(items, C);
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const r = feasible(items, C, kinds, mid, nodeLimit);
    if (r === false) lo = mid + 1; else hi = mid;  // true or unknown: do not claim more than proven
  }
  return lo;
}

function lpt(items, C) {
  const load = new Array(C).fill(0);
  for (const x of items) { let b = x.ok[0]; for (const c of x.ok) if (load[c] < load[b]) b = c; load[b] += x.w; }
  return Math.max(...load);
}

// true = fits, false = proven not to fit, null = gave up
function feasible(items, C, kinds, cap, nodeLimit) {
  const load = new Array(C).fill(0);
  let nodes = 0;
  const suffix = new Array(items.length + 1).fill(0);
  for (let i = items.length - 1; i >= 0; i--) suffix[i] = suffix[i + 1] + items[i].w;
  const go = i => {
    if (i === items.length) return true;
    if (++nodes > nodeLimit) return null;
    // room left on the courts this and later items may use must hold them (a cheap prune)
    let room = 0; for (let c = 0; c < C; c++) room += cap - load[c];
    if (room < suffix[i]) return false;
    const x = items[i];
    const tried = new Set();
    let unknown = false;
    for (const c of x.ok) {
      if (load[c] + x.w > cap) continue;
      // two courts of the same kind with the same load are interchangeable: try only one of them
      const sig = `${load[c]}|${kinds[c]}`;
      if (tried.has(sig)) continue;
      tried.add(sig);
      load[c] += x.w;
      const r = go(i + 1);
      load[c] -= x.w;
      if (r === true) return true;
      if (r === null) unknown = true;
    }
    return unknown ? null : false;
  };
  return go(0);
}
