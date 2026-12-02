// The methods compared (research report, "next benchmark"):
//   A0  list scheduling with a priority rule, no search (biggest division first / longest chain first /
//       youngest first spread round by round); the best of the three
//   A1  the spike: youngest first to the least-loaded court, then move or swap divisions off the court
//       that ends last while the day gets shorter (every try re-runs the whole day)
//   A2  A1's plan as a start, then simulated annealing over the same moves plus reordering on a court,
//       with restarts from the best (the decoder is fast enough that no incremental evaluation is needed;
//       see the evaluations per second in the results)
//   A3  one list of divisions decoded by the serial scheduler (fills gaps), improved by simulated
//       annealing over the list
// All of them build schedules only through the decoders, so every result is checked the same way.
import { decodeParallel } from './parallel.mjs';
import { decodeSerial } from './serial.mjs';
import { score } from './metrics.mjs';
import { rng } from './rng.mjs';

const now = () => performance.now();

// Divisions to courts in the given order, each to the eligible court with the least work so far.
// One load for courts that run both events at once (or one after the other on the same court);
// "poomsae first venue-wide" keeps a load per event, since the two phases do not share time.
function assign(P, divs) {
  const { inst, C, divWork, divKind, eligible } = P;
  const shared = inst.order !== 'poomsaeFirst';
  const loadK = new Array(C).fill(0), loadP = shared ? loadK : new Array(C).fill(0);
  const orders = Array.from({ length: C }, () => []);
  for (const d of divs) {
    const load = divKind[d] === 'K' ? loadK : loadP;
    let b = eligible[d][0];
    for (const c of eligible[d]) if (load[c] < load[b]) b = c;
    load[b] += divWork[d];
    orders[b].push(d);
  }
  return orders;
}
const ids = P => [...Array(P.D).keys()];
const byAge = P => (a, b) => P.age[a] - P.age[b] || (P.divKind[a] === P.divKind[b] ? 0 : P.divKind[a] === 'P' ? -1 : 1) || a - b;

function run(P, orders, mode, opts) {
  const sol = decodeParallel(P, orders, mode, opts);
  return { sol, f: score(P, sol), orders, opts };
}

export function A0(P, mode) {
  const t0 = now();
  const rules = {
    size: () => run(P, assign(P, ids(P).sort((a, b) => P.divWork[b] - P.divWork[a] || a - b)), mode, {}),
    chain: () => run(P, assign(P, ids(P).sort((a, b) => P.divAlone[b] - P.divAlone[a] || a - b)), mode, {}),
    round: () => run(P, assign(P, ids(P).sort(byAge(P))), mode, { roundFirst: true }),
  };
  let best = null; const each = {};
  for (const [k, f] of Object.entries(rules)) { const r = f(); each[k] = r.f; if (!best || r.f < best.f) best = { ...r, rule: k }; }
  return { ...best, evals: 3, ms: now() - t0, each };
}

const cloneOrders = o => o.map(x => [...x]);

function latestCourt(P, sol, orders) {
  const ends = orders.map(list => Math.max(0, ...list.flatMap(d => P.divTasks[d].map(t => sol.start[t] + P.dur[t]))));
  return ends.indexOf(Math.max(...ends));
}

export function A1(P, mode, budgetMs) {
  const t0 = now(), age = byAge(P);
  const sortAge = list => list.sort(age);
  let cur = run(P, assign(P, ids(P).sort(age)), mode, {});
  let evals = 1, timeToBest = now() - t0;
  const initF = cur.f;
  outer: for (let better = true; better;) {
    better = false;
    const late = latestCourt(P, cur.sol, cur.orders);
    let bestMove = null;
    for (const d of cur.orders[late]) for (let c = 0; c < P.C; c++) {
      if (c === late || !P.eligible[d].includes(c)) continue;
      for (const o of [null, ...cur.orders[c].filter(o => P.eligible[o].includes(late))]) {
        if (now() - t0 > budgetMs) break outer;
        const ord = cloneOrders(cur.orders);
        ord[late] = ord[late].filter(x => x !== d); ord[c].push(d);
        if (o !== null) { ord[c] = ord[c].filter(x => x !== o); ord[late].push(o); }
        sortAge(ord[late]); sortAge(ord[c]);
        const r = run(P, ord, mode, {}); evals++;
        if (r.f < cur.f - 0.5 && (!bestMove || r.f < bestMove.f)) bestMove = r;
      }
    }
    if (bestMove) { cur = bestMove; better = true; timeToBest = now() - t0; }
  }
  return { ...cur, evals, ms: now() - t0, initF, timeToBest };
}

// Simulated annealing; the temperature falls with the time used.
function anneal({ budgetMs, seed, init, neighbour, evaluate }) {
  const t0 = now(), r = rng(seed);
  let cur = init, best = init, evals = 0, timeToBest = 0, sinceBest = 0;
  const T0 = 120, T1 = 2;
  for (;;) {
    const el = now() - t0;
    if (el > budgetMs) break;
    const T = T0 * Math.pow(T1 / T0, el / budgetMs);
    const cand = evaluate(neighbour(cur, r));
    evals++;
    if (!cand) continue;
    const delta = cand.f - cur.f;
    if (delta <= 0 || r.next() < Math.exp(-delta / T)) cur = cand;
    if (cur.f < best.f - 1e-9) { best = cur; timeToBest = now() - t0; sinceBest = 0; }
    else if (++sinceBest > 1500) { cur = best; sinceBest = 0; }   // restart from the best
  }
  return { best, evals, timeToBest };
}

export function A2(P, mode, budgetMs, seed) {
  const t0 = now();
  const a0 = A0(P, mode);
  const start = run(P, assign(P, ids(P).sort(byAge(P))), mode, {});
  const init = a0.f <= start.f ? run(P, a0.orders, mode, {}) : start;   // keep the default tie rule
  const neighbour = (cur, r) => {
    const ord = cloneOrders(cur.orders);
    const x = r.next();
    if (x < 0.4) {                                        // move a division to another court
      const late = latestCourt(P, cur.sol, cur.orders);
      const from = r.next() < 0.5 && ord[late].length ? late : r.int(P.C);
      if (!ord[from].length) return null;
      const d = r.pick(ord[from]);
      const to = P.eligible[d].filter(c => c !== from);
      if (!to.length) return null;
      const c = r.pick(to);
      ord[from].splice(ord[from].indexOf(d), 1);
      ord[c].splice(r.int(ord[c].length + 1), 0, d);
    } else if (x < 0.7) {                                 // swap two divisions between courts
      const c1 = r.int(P.C), c2 = r.int(P.C);
      if (c1 === c2 || !ord[c1].length || !ord[c2].length) return null;
      const i = r.int(ord[c1].length), j = r.int(ord[c2].length);
      const d = ord[c1][i], e = ord[c2][j];
      if (!P.eligible[d].includes(c2) || !P.eligible[e].includes(c1)) return null;
      ord[c1][i] = e; ord[c2][j] = d;
    } else {                                              // reorder on one court
      const c = r.int(P.C);
      if (ord[c].length < 2) return null;
      const i = r.int(ord[c].length);
      const [d] = ord[c].splice(i, 1);
      ord[c].splice(r.int(ord[c].length + 1), 0, d);
    }
    return ord;
  };
  const evaluate = ord => (ord ? run(P, ord, mode, {}) : null);
  const left = Math.max(0, budgetMs - (now() - t0));
  const res = anneal({ budgetMs: left, seed, init, neighbour, evaluate });
  return { ...res.best, evals: res.evals + 5, ms: now() - t0, initF: init.f, timeToBest: res.timeToBest };
}

export function A3(P, mode, budgetMs, seed) {
  const t0 = now();
  const runS = list => { const sol = decodeSerial(P, list, mode); return { sol, f: score(P, sol), list }; };
  const a = runS(ids(P).sort((x, y) => P.divWork[y] - P.divWork[x] || x - y));
  const b = runS(ids(P).sort(byAge(P)));
  const init = a.f <= b.f ? a : b;
  const neighbour = (cur, r) => {
    const list = [...cur.list];
    const i = r.int(list.length), j = r.int(list.length);
    if (i === j) return null;
    if (r.next() < 0.6) { const [d] = list.splice(i, 1); list.splice(j, 0, d); }
    else [list[i], list[j]] = [list[j], list[i]];
    return list;
  };
  const evaluate = list => (list ? runS(list) : null);
  const left = Math.max(0, budgetMs - (now() - t0));
  const res = anneal({ budgetMs: left, seed, init, neighbour, evaluate });
  return { ...res.best, evals: res.evals + 2, ms: now() - t0, initF: init.f, timeToBest: res.timeToBest };
}
