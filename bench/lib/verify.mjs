// An independent check of a schedule, written from the instance alone (it shares no code with the
// schedulers). Returns a list of problems; a good schedule has none.
//   start[t]  : start second of task t
//   courtOf[d]: the court of division d
export function verify(inst, sol, mode) {
  const { start, courtOf } = sol;
  const { rest, cross, sw, cap } = inst.params;
  const problems = [];
  const bad = msg => { if (problems.length < 50) problems.push(msg); else problems.overflow = (problems.overflow || 0) + 1; };
  const end = t => start[t.id] + t.dur;
  const courtOfTask = t => courtOf[t.div];

  for (const t of inst.tasks) {
    if (!(start[t.id] >= 0)) { bad(`unscheduled ${t.id}`); continue; }
    const c = courtOfTask(t);
    if (!(c >= 0) || !inst.courts[c].includes(t.kind)) bad(`wrong court ${t.id}`);
  }
  if (problems.length) return problems;

  // a court runs one thing at a time
  const byCourt = inst.courts.map(() => []);
  for (const t of inst.tasks) byCourt[courtOfTask(t)].push(t);
  for (const list of byCourt) {
    list.sort((a, b) => start[a.id] - start[b.id]);
    for (let i = 1; i < list.length; i++) if (start[list[i].id] < end(list[i - 1])) bad(`court overlap ${list[i - 1].id}/${list[i].id}`);
  }
  // bracket order and rest
  for (const t of inst.tasks) for (const [j, lag] of t.deps) if (start[t.id] < end(inst.tasks[j]) + lag) bad(`rest after ${j} -> ${t.id}`);
  // the day's layout
  const P = inst.tasks.filter(t => t.kind === 'P'), K = inst.tasks.filter(t => t.kind === 'K');
  if (inst.order === 'poomsaeFirst' && P.length) {
    const pEnd = Math.max(...P.map(end));
    for (const t of K) if (start[t.id] < pEnd + sw) bad(`kyorugi before poomsae ends ${t.id}`);
  }
  if (inst.order === 'courtByCourt') {
    inst.courts.forEach((_, c) => {
      const ps = P.filter(t => courtOfTask(t) === c);
      if (!ps.length) return;
      const pEnd = Math.max(...ps.map(end));
      for (const t of K) if (courtOfTask(t) === c && start[t.id] < pEnd + sw) bad(`kyorugi before this court's poomsae ends ${t.id}`);
    });
  }
  // at most `cap` divisions in progress on a court
  const span = inst.divisions.map(d => {
    const ts = inst.tasks.filter(t => t.div === d.id);
    return [Math.min(...ts.map(t => start[t.id])), Math.max(...ts.map(end))];
  });
  inst.courts.forEach((_, c) => {
    const ev = [];
    inst.divisions.forEach(d => { if (courtOf[d.id] === c) { ev.push([span[d.id][0], 1]); ev.push([span[d.id][1], -1]); } });
    ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let n = 0;
    for (const [, x] of ev) { n += x; if (n > cap) { bad(`court ${c} runs ${n} divisions at once`); break; } }
  });
  // athletes: never in two places. Worst case for brackets: anyone who could be in a bout is held for it.
  const unsafe = athleteClashes(inst, sol);
  if (mode !== 'none') for (const u of unsafe.slice(0, 10)) bad(u);
  problems.unsafe = unsafe.length;
  return problems;
}

export function athleteClashes(inst, sol) {
  const { start } = sol;
  const { rest, cross } = inst.params;
  const per = new Map();
  for (const t of inst.tasks) {
    const s = start[t.id];
    const occ = t.kind === 'P' ? t.athletes.map((a, i) => [a, s + i * t.per, s + (i + 1) * t.per]) : t.athletes.map(a => [a, s, s + t.dur]);
    for (const [a, x, y] of occ) { if (!per.has(a)) per.set(a, []); per.get(a).push([x, y, t]); }
  }
  const rr = new Set(inst.divisions.filter(d => d.rr).map(d => d.id));
  const out = [];
  for (const [a, list] of per) {
    list.sort((p, q) => p[0] - q[0]);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const [s1, e1, t1] = list[i], [s2, e2, t2] = list[j];
      let gap;
      if (t1.div === t2.div) { if (!rr.has(t1.div)) continue; gap = rest; } else gap = cross;
      if (s2 < e1 + gap && s1 < e2 + gap) out.push(`athlete ${a}: ${t1.id} and ${t2.id} too close`);
    }
  }
  return out;
}
