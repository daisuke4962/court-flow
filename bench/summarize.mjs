// Turns results/results.jsonl into results/summary.md (Japanese, for the user) and prints it.
//   node summarize.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const dir = new URL('./results/', import.meta.url);
const rows = readFileSync(new URL('./results.jsonl', dir), 'utf8').trim().split('\n').map(l => JSON.parse(l));
// CP-SAT results, when there are any (results/cpsat.jsonl: { id, makespan, bound, status, seconds })
const cp = existsSync(new URL('./cpsat.jsonl', dir))
  ? new Map(readFileSync(new URL('./cpsat.jsonl', dir), 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)).map(r => [r.id, r]))
  : new Map();

const main = rows.filter(r => r.mode === 'division');
const ids = [...new Set(main.map(r => r.id))].sort();
// best known length and best lower bound per instance
const bestKnown = new Map(), bestLB = new Map();
for (const id of ids) {
  const rs = main.filter(r => r.id === id);
  let bk = Math.min(...rs.map(r => r.makespan));
  let lb = rs[0].lb.best;
  const c = cp.get(id);
  if (c) { if (c.makespan > 0) bk = Math.min(bk, c.makespan); if (c.bound > lb) lb = c.bound; }
  bestKnown.set(id, bk); bestLB.set(id, lb);
}
const min = s => s / 60;
const f1 = x => (Math.round(x * 10) / 10).toFixed(1);
const mean = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const pct = (xs, p) => xs.filter(p).length / xs.length * 100;

const lines = [];
const out = s => lines.push(s);
const methods = [['A0', 0], ...[1000, 5000, 30000].flatMap(b => ['A1', 'A2', 'A3'].map(m => [m, b]))];
const label = { A0: 'A0 優先規則', A1: 'A1 試作', A2: 'A2 焼きなまし', A3: 'A3 直列SGS' };
const budgetLabel = b => (b ? `${b / 1000}秒` : '—');

out(`# Court Flow 手法比較の結果`);
out('');
out(`例題 ${ids.length} 問（S・M・L 各 ${ids.length / 3} 問、6つの大会形式）。安全の扱いは「同じ選手を含む階級は重ねない」（division）。`);
out(`差はすべて分。「下限との差」は4つの下限の最大${cp.size ? '（CP-SAT の証明済み下限があればそれも）' : ''}から、「最良との差」はその例題で見つかった一番短い日程から。`);
out('');
for (const cls of ['S', 'M', 'L']) {
  const inCls = main.filter(r => r.cls === cls);
  const n = new Set(inCls.map(r => r.id)).size;
  const tasks = mean([...new Set(inCls.map(r => r.id))].map(id => inCls.find(r => r.id === id).tasks));
  out(`## ${cls}（${n} 問、平均 ${Math.round(tasks)} 試合）`);
  out('');
  out('| 手法 | 予算 | 下限との差 平均 | 最良との差 平均 | 最良から5分以内 | 最大の差 | 評価回数/秒 | 最良に達した時間 | 階級の空き 平均 | 待ち P95 | 違反 |');
  out('|---|---|---|---|---|---|---|---|---|---|---|');
  for (const [m, b] of methods) {
    const rs = inCls.filter(r => r.method === m && r.budget === b);
    if (!rs.length) continue;
    const gLB = rs.map(r => min(r.makespan - bestLB.get(r.id)));
    const gBK = rs.map(r => min(r.makespan - bestKnown.get(r.id)));
    const eps = mean(rs.map(r => r.evals / Math.max(r.ms, 1) * 1000));
    out(`| ${label[m]} | ${budgetLabel(b)} | ${f1(mean(gLB))} | ${f1(mean(gBK))} | ${Math.round(pct(gBK, g => g <= 5))}% | ${f1(Math.max(...gBK))} | ${Math.round(eps)} | ${f1(mean(rs.map(r => r.timeToBest / 1000)))}秒 | ${f1(mean(rs.map(r => min(r.excessAvg))))} | ${f1(mean(rs.map(r => min(r.waitP95))))} | ${rs.reduce((s, r) => s + r.problems, 0)} |`);
  }
  out('');
}

// by format, best method at 5 s
out('## 大会形式ごと（5秒、下限との差の平均）');
out('');
out('| 形式 | A1 | A2 | A3 |');
out('|---|---|---|---|');
for (const fmt of [...new Set(main.map(r => r.format))]) {
  const cell = m => f1(mean(main.filter(r => r.format === fmt && r.method === m && r.budget === 5000).map(r => min(r.makespan - bestLB.get(r.id)))));
  out(`| ${fmt} | ${cell('A1')} | ${cell('A2')} | ${cell('A3')} |`);
}
out('');

// which lower bound decides
const lbWin = {};
for (const id of ids) {
  const lb = main.find(r => r.id === id).lb;
  const k = ['load', 'binpack', 'chain', 'athlete'].filter(x => lb[x] === lb.best).join('+');
  lbWin[k] = (lbWin[k] || 0) + 1;
}
out(`## どの下限が効いたか`);
out('');
out(Object.entries(lbWin).map(([k, v]) => `${k}: ${v} 問`).join('、'));
out('');

// A0 rules
const a0 = main.filter(r => r.method === 'A0');
const ruleWins = {};
for (const r of a0) ruleWins[r.rule] = (ruleWins[r.rule] || 0) + 1;
out(`## A0 で一番良かった規則`);
out('');
out(Object.entries(ruleWins).map(([k, v]) => `${k}: ${v} 問`).join('、'));
out('');

// the cost of the safety rule
const kp = rows.filter(r => r.method === 'A2' && r.budget === 5000 && r.format.startsWith('KP'));
const byId = new Map();
for (const r of kp) { if (!byId.has(r.id)) byId.set(r.id, {}); byId.get(r.id)[r.mode] = r; }
const trip = [...byId.values()].filter(x => x.division && x.task && x.none);
if (trip.length) {
  out(`## 両種目の選手の扱いによる差（A2・5秒、両種目のある ${trip.length} 問）`);
  out('');
  out('| 比べるもの | 平均 | 最大 |');
  out('|---|---|---|');
  const d1 = trip.map(x => min(x.division.makespan - x.none.makespan));
  const d2 = trip.map(x => min(x.task.makespan - x.none.makespan));
  const d3 = trip.map(x => min(x.division.makespan - x.task.makespan));
  out(`| 階級単位（division）− 制約なし | ${f1(mean(d1))} | ${f1(Math.max(...d1))} |`);
  out(`| 試合単位（task）− 制約なし | ${f1(mean(d2))} | ${f1(Math.max(...d2))} |`);
  out(`| 階級単位 − 試合単位 | ${f1(mean(d3))} | ${f1(Math.max(...d3))} |`);
  out('');
  const unsafe = trip.map(x => x.none.unsafe);
  out(`制約なしの日程で、同じ選手が近すぎる組（最悪の場合）: 平均 ${f1(mean(unsafe))} 組、0 組だった例題 ${unsafe.filter(u => u === 0).length}/${trip.length}。`);
  out('');
  out('| 比べるもの（両種目の割合別） | 0% | 10% | 30% |');
  out('|---|---|---|---|');
  const byDual = (fn) => [0, 0.1, 0.3].map(dl => { const xs = trip.filter(x => x.division.dual === dl).map(fn); return xs.length ? f1(mean(xs)) : '—'; }).join(' | ');
  out(`| 階級単位 − 制約なし | ${byDual(x => min(x.division.makespan - x.none.makespan))} |`);
  out(`| 試合単位 − 制約なし | ${byDual(x => min(x.task.makespan - x.none.makespan))} |`);
  out(`| 待ち P95：階級単位 | ${byDual(x => min(x.division.waitP95))} |`);
  out(`| 待ち P95：試合単位 | ${byDual(x => min(x.task.waitP95))} |`);
  out('');
}
if (cp.size) {
  out(`## CP-SAT（A4）`);
  out('');
  out('A2 の一番良い日程をヒントに渡し、各60秒・8スレッドで解いた。OPTIMAL＝最適と証明、FEASIBLE＝日程はあるが証明なし、UNKNOWN＝時間内に日程なし。');
  out('');
  out('| 規模 | OPTIMAL | FEASIBLE | UNKNOWN | Node より短い | 下限が Node の下限より強い |');
  out('|---|---|---|---|---|---|');
  for (const cls of ['S', 'M', 'L']) {
    const cs = [...cp.values()].filter(c => c.id[0] === cls);
    const n = s => cs.filter(c => c.status === s).length;
    const nodeBest = id => Math.min(...main.filter(r => r.id === id).map(r => r.makespan));
    const shorter = cs.filter(c => c.makespan > 0 && c.makespan < nodeBest(c.id)).length;
    const stronger = cs.filter(c => c.bound > main.find(r => r.id === c.id).lb.best).length;
    out(`| ${cls} | ${n('OPTIMAL')} | ${n('FEASIBLE')} | ${n('UNKNOWN')} | ${shorter} | ${stronger} |`);
  }
  out('');
}
writeFileSync(new URL('./summary.md', dir), lines.join('\n') + '\n');
console.log(lines.join('\n'));
