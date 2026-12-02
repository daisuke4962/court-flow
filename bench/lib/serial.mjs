// The serial scheduler (serial schedule generation scheme). Takes one list of divisions and places them one
// at a time, whole: each goes to the court where it would finish earliest, its bouts as early as they fit
// (gaps left by earlier divisions can be filled). Phased formats place every poomsae division first.
import { INF } from './model.mjs';

export function decodeSerial(P, list, mode) {
  const { inst, T, D, C, div, dur, divTasks, divKind, rr, occ, conflicts, eligible, deps } = P;
  const { rest, cross, sw, cap } = inst.params;
  const order = inst.order;
  const start = new Int32Array(T).fill(-1);
  const courtOf = new Int32Array(D).fill(-1);
  const spanS = new Int32Array(D), spanE = new Int32Array(D);
  const courtBusy = Array.from({ length: C }, () => []);    // sorted [s, e]
  const courtSpans = Array.from({ length: C }, () => []);   // [s, e] of placed divisions
  const busy = new Map();                                   // athlete -> [s, e, div]
  const trackAll = mode === 'task';
  let pEnd = -1; const pEndOn = new Int32Array(C).fill(-1);
  let makespan = 0;

  const seq = order === 'parallel' ? list : [...list.filter(d => divKind[d] === 'P'), ...list.filter(d => divKind[d] === 'K')];

  const slot = (c, temp, s, du) => {
    const L = courtBusy[c];
    for (let moved = true; moved;) {
      moved = false;
      let lo = 0, hi = L.length;                            // first interval ending after s
      while (lo < hi) { const m = (lo + hi) >> 1; if (L[m][1] <= s) lo = m + 1; else hi = m; }
      for (let i = lo; i < L.length && L[i][0] < s + du; i++) if (L[i][1] > s) { s = L[i][1]; moved = true; }
      for (const [a, b] of temp) if (a < s + du && s < b) { s = b; moved = true; }
    }
    return s;
  };
  const athletePush = (t, d, s, tempAth) => {
    for (let moved = true; moved;) {
      moved = false;
      for (const [a, off, len] of occ[t]) {
        const as = s + off, ae = as + len;
        if (trackAll) for (const [bs, be, bd] of busy.get(a) || []) {
          if (bd === d) continue;
          if (as < be + cross && ae + cross > bs) { s = be + cross - off; moved = true; break; }
        }
        if (moved) break;
        if (rr[d]) for (const [b, bs, be] of tempAth) {
          if (b !== a) continue;
          if (as < be + rest && ae + rest > bs) { s = be + rest - off; moved = true; break; }
        }
        if (moved) break;
      }
    }
    return s;
  };

  function place(d, c, lo) {
    for (let iter = 0; iter < 500; iter++) {
      const temp = [], tempAth = [], st = new Map();
      let s0 = INF, e0 = 0;
      for (const t of divTasks[d]) {
        let s = lo;
        for (const [j, lag] of deps[t]) { const x = st.get(j) + dur[j] + lag; if (x > s) s = x; }
        for (let k = 0; k < 100; k++) {
          const a = slot(c, temp, s, dur[t]);
          const b = (trackAll || rr[d]) ? athletePush(t, d, a, tempAth) : a;
          if (b === a) { s = a; break; }
          s = b;
        }
        st.set(t, s);
        temp.push([s, s + dur[t]]);
        if (rr[d]) for (const [a, off, len] of occ[t]) tempAth.push([a, s + off, s + off + len]);
        if (s < s0) s0 = s; if (s + dur[t] > e0) e0 = s + dur[t];
      }
      let bump = -1;
      if (mode === 'division') for (const e of conflicts[d]) {
        if (courtOf[e] < 0) continue;
        if (s0 < spanE[e] + cross && spanS[e] < e0 + cross) bump = Math.max(bump, spanE[e] + cross);
      }
      if (bump < 0) {
        // at most `cap` divisions open at once on this court
        const over = courtSpans[c].filter(([a, b]) => a < e0 && s0 < b);
        if (over.length >= cap) {
          const ev = [];
          for (const [a, b] of over) { ev.push([Math.max(a, s0), 1]); ev.push([Math.min(b, e0), -1]); }
          ev.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
          let n = 0, worst = 0;
          for (const [, x] of ev) { n += x; if (n > worst) worst = n; }
          if (worst + 1 > cap) bump = Math.min(...over.map(([, b]) => b).filter(b => b > lo));
        }
      }
      if (bump < 0) return { st, s0, e0 };
      lo = Math.max(lo + 1, bump);
    }
    return null;
  }

  for (const d of seq) {
    let best = null;
    for (const c of eligible[d]) {
      let lo = 0;
      if (divKind[d] === 'K') {
        if (order === 'poomsaeFirst' && pEnd >= 0) lo = pEnd + sw;
        if (order === 'courtByCourt' && pEndOn[c] >= 0) lo = pEndOn[c] + sw;
      }
      const r = place(d, c, lo);
      if (!r) continue;
      if (!best || r.e0 < best.r.e0 || (r.e0 === best.r.e0 && r.s0 < best.r.s0)) best = { r, c };
    }
    if (!best) throw new Error('serial: could not place a division');
    const { r, c } = best;
    courtOf[d] = c; spanS[d] = r.s0; spanE[d] = r.e0;
    courtSpans[c].push([r.s0, r.e0]);
    for (const [t, s] of r.st) {
      start[t] = s;
      const L = courtBusy[c], iv = [s, s + dur[t]];
      let i = L.length; while (i > 0 && L[i - 1][0] > s) i--;
      L.splice(i, 0, iv);
      if (trackAll || rr[d]) for (const [a, off, len] of occ[t]) { if (!busy.has(a)) busy.set(a, []); busy.get(a).push([s + off, s + off + len, d]); }
    }
    if (r.e0 > makespan) makespan = r.e0;
    if (divKind[d] === 'P') { if (r.e0 > pEnd) pEnd = r.e0; if (r.e0 > pEndOn[c]) pEndOn[c] = r.e0; }
  }
  return { start, courtOf, makespan };
}
