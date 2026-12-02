// The list scheduler (parallel schedule generation scheme). Given which court takes each division and the
// order the divisions open on each court, it runs the day forward in time: whenever a court is free it
// starts the bout that can begin soonest. The same engine is meant to dispatch bouts on the day.
//
// A plan is `orders`: for each court, its divisions in the order they open. A court runs at most `cap`
// divisions at once; the next one opens when there is room. Ties go to a division already running, then
// the lower round, then the court's order (or, with roundFirst, the lower round first).
import { INF } from './model.mjs';

export function decodeParallel(P, orders, mode, opts = {}) {
  const { inst, T, D, C, div, dur, isK, round, succ, divTasks, rr, occ, conflicts } = P;
  const { rest, cross, sw, cap } = inst.params;
  const order = inst.order;
  const roundFirst = !!opts.roundFirst;

  const start = new Int32Array(T).fill(-1);
  const readyAt = new Int32Array(T);
  const depLeft = Int32Array.from(P.deps, d => d.length);
  const opened = new Uint8Array(D), left = Int32Array.from(divTasks, ts => ts.length);
  const divStart = new Int32Array(D).fill(-1), divEnd = new Int32Array(D);
  const courtOf = new Int32Array(D).fill(-1), idxOf = new Int32Array(D);
  orders.forEach((list, c) => list.forEach((d, i) => { courtOf[d] = c; idxOf[d] = i; }));
  const ready = Array.from({ length: D }, () => []);
  for (let t = 0; t < T; t++) if (depLeft[t] === 0) ready[div[t]].push(t);
  const free = new Int32Array(C);
  const ptr = new Int32Array(C);
  const openList = Array.from({ length: C }, () => []);
  let pLeft = 0, pEnd = -1;
  const pLeftOn = new Int32Array(C), pEndOn = new Int32Array(C).fill(-1);
  for (let t = 0; t < T; t++) if (!isK[t]) { pLeft++; pLeftOn[courtOf[div[t]]]++; }
  const busy = new Map();                         // athlete -> [s, e, division]
  const trackAll = mode === 'task';

  function earliest(t, c, base) {
    let s = base > readyAt[t] ? base : readyAt[t];
    const d = div[t];
    if (isK[t]) {
      if (order === 'poomsaeFirst') { if (pLeft > 0) return INF; if (pEnd >= 0 && pEnd + sw > s) s = pEnd + sw; }
      else if (order === 'courtByCourt') { if (pLeftOn[c] > 0) return INF; if (pEndOn[c] >= 0 && pEndOn[c] + sw > s) s = pEndOn[c] + sw; }
    }
    if (mode === 'division') {
      for (const e of conflicts[d]) {
        if (!opened[e]) continue;
        if (left[e] > 0) return INF;              // the other division is still running
        if (divEnd[e] + cross > s) s = divEnd[e] + cross;
      }
    }
    if (trackAll || rr[d]) {
      for (let moved = true; moved;) {
        moved = false;
        for (const [a, off, len] of occ[t]) {
          const list = busy.get(a);
          if (!list) continue;
          const as = s + off, ae = as + len;
          for (const [bs, be, bd] of list) {
            let gap;
            if (bd === d) { if (!rr[d]) continue; gap = rest; }
            else { if (!trackAll) continue; gap = cross; }
            if (as < be + gap && ae + gap > bs) { s = be + gap - off; moved = true; break; }
          }
          if (moved) break;
        }
      }
    }
    return s;
  }

  let makespan = 0;
  for (let n = 0; n < T; n++) {
    let bt = -1, bs = INF, bc = -1, k1 = 0, k2 = 0, k3 = 0;
    const consider = (t, c, cont) => {
      const s = earliest(t, c, free[c]);
      if (s >= INF) return false;
      const a1 = roundFirst ? round[t] : cont, a2 = roundFirst ? cont : round[t], a3 = idxOf[div[t]];
      if (s < bs || (s === bs && (a1 < k1 || (a1 === k1 && (a2 < k2 || (a2 === k2 && a3 < k3)))))) { bt = t; bs = s; bc = c; k1 = a1; k2 = a2; k3 = a3; }
      return true;
    };
    for (let c = 0; c < C; c++) {
      for (const d of openList[c]) for (const t of ready[d]) consider(t, c, 0);
      if (openList[c].length < cap) {
        const list = orders[c];
        while (ptr[c] < list.length && opened[list[ptr[c]]]) ptr[c]++;
        // the first division in the court's order that can start (skipping ones blocked for now)
        for (let k = ptr[c]; k < list.length; k++) {
          const d = list[k];
          if (opened[d]) continue;
          let any = false;
          for (const t of ready[d]) if (consider(t, c, 1)) any = true;
          if (any) break;
        }
      }
    }
    if (bt < 0) throw new Error('deadlock: nothing can start');
    const t = bt, c = bc, d = div[t], e = bs + dur[t];
    start[t] = bs; free[c] = e;
    if (e > makespan) makespan = e;
    if (!opened[d]) { opened[d] = 1; divStart[d] = bs; openList[c].push(d); }
    left[d]--; if (e > divEnd[d]) divEnd[d] = e;
    if (left[d] === 0) openList[c].splice(openList[c].indexOf(d), 1);
    const rl = ready[d]; rl.splice(rl.indexOf(t), 1);
    for (const [u, lag] of succ[t]) {
      if (e + lag > readyAt[u]) readyAt[u] = e + lag;
      if (--depLeft[u] === 0) ready[div[u]].push(u);
    }
    if (!isK[t]) { pLeft--; pLeftOn[c]--; if (e > pEnd) pEnd = e; if (e > pEndOn[c]) pEndOn[c] = e; }
    if (trackAll || rr[d]) for (const [a, off, len] of occ[t]) { if (!busy.has(a)) busy.set(a, []); busy.get(a).push([bs + off, bs + off + len, d]); }
  }
  return { start, courtOf, makespan };
}
