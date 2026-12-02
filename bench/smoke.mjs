// Quick check: one instance per class and format, every method briefly, every result verified.
//   node smoke.mjs [budgetMs] [mode]
import { generate, FORMATS } from './lib/generate.mjs';
import { prepare } from './lib/model.mjs';
import { lowerBounds } from './lib/bounds.mjs';
import { verify } from './lib/verify.mjs';
import { measure } from './lib/metrics.mjs';
import { A0, A1, A2, A3 } from './lib/methods.mjs';

const budget = Number(process.argv[2] || 1000);
const mode = process.argv[3] || 'division';
const min = s => (s / 60).toFixed(1);
for (const cls of ['S', 'M', 'L']) for (let idx = 0; idx < FORMATS.length; idx++) {
  const inst = generate(cls, idx);
  const P = prepare(inst);
  const t0 = performance.now();
  const lb = lowerBounds(P, mode);
  const lbMs = performance.now() - t0;
  const nK = inst.tasks.filter(t => t.kind === 'K').length;
  const line = [`${inst.id} ${inst.format.padEnd(16)} courts ${inst.courts.length} tasks ${inst.tasks.length} (K ${nK}) divs ${inst.divisions.length} | LB ${min(lb.best)} [load ${min(lb.load)} chain ${min(lb.chain)} bin ${min(lb.binpack)} ath ${min(lb.athlete)}] ${lbMs.toFixed(0)}ms`];
  for (const [name, fn] of [['A0', () => A0(P, mode)], ['A1', () => A1(P, mode, budget)], ['A2', () => A2(P, mode, budget, 1)], ['A3', () => A3(P, mode, budget, 1)]]) {
    const r = fn();
    const probs = verify(inst, r.sol, mode);
    const m = measure(P, r.sol);
    line.push(`  ${name} ${min(m.makespan)} (+${min(m.makespan - lb.best)}) evals ${r.evals} ${r.ms.toFixed(0)}ms excess ${min(m.excessAvg)} wait95 ${min(m.waitP95)} ${probs.length ? 'PROBLEMS ' + probs.slice(0, 3).join('; ') : 'ok'}`);
  }
  console.log(line.join('\n'));
}
