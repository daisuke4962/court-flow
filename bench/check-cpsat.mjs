// Checks every CP-SAT schedule in results/cpsat.jsonl with the same independent verifier as the Node methods.
//   node check-cpsat.mjs
import { readFileSync } from 'node:fs';
import { verify } from './lib/verify.mjs';

const dir = new URL('./results/', import.meta.url);
const rows = readFileSync(new URL('./cpsat.jsonl', dir), 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
let bad = 0;
for (const r of rows) {
  if (!r.start) { console.log(`${r.id} ${r.status} (no schedule)`); continue; }
  const inst = JSON.parse(readFileSync(new URL(`./instances/${r.id}.json`, dir), 'utf8'));
  const probs = verify(inst, { start: r.start, courtOf: r.courtOf }, 'division');
  const real = Math.max(...inst.tasks.map(t => r.start[t.id] + t.dur));
  if (probs.length || real !== r.makespan) { bad++; console.log(`${r.id} ${r.status} PROBLEMS ${probs.slice(0, 3).join('; ')} length ${real} vs ${r.makespan}`); }
}
console.log(`${rows.length} CP-SAT results, ${bad} with problems`);
