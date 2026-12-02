// One benchmark job at a time: build the instance, run the method, check and measure the result.
import { parentPort } from 'node:worker_threads';
import { generate } from './lib/generate.mjs';
import { prepare } from './lib/model.mjs';
import { lowerBounds } from './lib/bounds.mjs';
import { verify } from './lib/verify.mjs';
import { measure } from './lib/metrics.mjs';
import { A0, A1, A2, A3 } from './lib/methods.mjs';
import { mix } from './lib/rng.mjs';

const cache = new Map();
function get(cls, idx) {
  const key = `${cls}${idx}`;
  if (!cache.has(key)) { const inst = generate(cls, idx); cache.set(key, { inst, P: prepare(inst), lb: {} }); }
  return cache.get(key);
}

parentPort.on('message', job => {
  const { cls, idx, method, budget, mode } = job;
  const c = get(cls, idx);
  const { inst, P } = c;
  if (!c.lb[mode]) c.lb[mode] = lowerBounds(P, mode);
  const seed = mix(inst.id, method, budget, mode);
  const fn = { A0: () => A0(P, mode), A1: () => A1(P, mode, budget), A2: () => A2(P, mode, budget, seed), A3: () => A3(P, mode, budget, seed) }[method];
  const r = fn();
  const problems = verify(inst, r.sol, mode);
  const m = measure(P, r.sol);
  parentPort.postMessage({
    id: inst.id, cls, idx, format: inst.format, courts: inst.courts.length, tasks: inst.tasks.length, divs: inst.divisions.length,
    dual: inst.params.dual, rest: inst.params.rest, rrSmall: inst.params.rrSmall,
    mode, method, budget, f: r.f, ...m, lb: c.lb[mode],
    evals: r.evals, ms: r.ms, timeToBest: r.timeToBest ?? r.ms, initF: r.initF ?? r.f, rule: r.rule, each: r.each,
    problems: problems.length, unsafe: problems.unsafe,
    start: mode === 'division' ? Array.from(r.sol.start) : undefined,
    courtOf: mode === 'division' ? Array.from(r.sol.courtOf) : undefined,
  });
});
