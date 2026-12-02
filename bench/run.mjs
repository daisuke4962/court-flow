// The benchmark: every instance, every method, the same time budgets, in parallel worker threads.
//   node run.mjs [perClass=24] [workers=16] [budgets=1000,5000,30000]
// Writes results/results.jsonl (one line per job) and results/instances/*.json (for the CP-SAT check).
import { Worker } from 'node:worker_threads';
import { mkdirSync, writeFileSync, createWriteStream } from 'node:fs';
import { generate } from './lib/generate.mjs';

const perClass = Number(process.argv[2] || 24);
const nWorkers = Number(process.argv[3] || 16);
const budgets = (process.argv[4] || '1000,5000,30000').split(',').map(Number);
const out = new URL('./results/', import.meta.url);
mkdirSync(new URL('./instances/', out), { recursive: true });

const jobs = [];
for (const cls of ['S', 'M', 'L']) for (let idx = 0; idx < perClass; idx++) {
  const inst = generate(cls, idx);
  writeFileSync(new URL(`./instances/${inst.id}.json`, out), JSON.stringify(inst));
  jobs.push({ cls, idx, method: 'A0', budget: 0, mode: 'division' });
  for (const budget of budgets) for (const method of ['A1', 'A2', 'A3']) jobs.push({ cls, idx, method, budget, mode: 'division' });
  // what the safety rule costs: the same method and budget under the other two rules
  if (inst.format.startsWith('KP')) for (const mode of ['task', 'none']) jobs.push({ cls, idx, method: 'A2', budget: 5000, mode });
}
// longest first, so the pool drains evenly
jobs.sort((a, b) => b.budget - a.budget);

const file = createWriteStream(new URL('./results.jsonl', out));
let done = 0, next = 0;
const t0 = Date.now();
await new Promise(resolve => {
  let alive = 0;
  const feed = w => {
    if (next >= jobs.length) { w.terminate(); if (--alive === 0) resolve(); return; }
    w.postMessage(jobs[next++]);
  };
  for (let i = 0; i < Math.min(nWorkers, jobs.length); i++) {
    const w = new Worker(new URL('./worker.mjs', import.meta.url));
    alive++;
    w.on('message', r => {
      file.write(JSON.stringify(r) + '\n');
      done++;
      if (r.problems) console.log(`PROBLEMS ${r.id} ${r.method} ${r.budget} ${r.mode}: ${r.problems}`);
      if (done % 25 === 0 || done === jobs.length) console.log(`${done}/${jobs.length} jobs, ${Math.round((Date.now() - t0) / 1000)} s`);
      feed(w);
    });
    w.on('error', e => { console.error(e); process.exitCode = 1; });
    feed(w);
  }
});
file.end();
console.log(`done in ${Math.round((Date.now() - t0) / 1000)} s`);
