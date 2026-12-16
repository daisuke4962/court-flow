import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anneal, buildModel, clock, decode, drift, publishTimes, quickPlan, toIds, toOrders, type Model, type Schedule } from './schedule.ts';
import { check } from './state.ts';
import { apply, initialState, type State } from './state.ts';
import { blankAthlete } from './entries.ts';
import { blankCategory, type Category } from './categories.ts';
import { DEFAULT_SETTINGS, defaultDay } from './settings.ts';
import { drawBracket } from './draw.ts';

const lcg = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** Checks a schedule against the rules, written apart from the scheduler. Returns the problems. */
function verify(M: Model, sch: Schedule): string[] {
  const out: string[] = [];
  const { tasks } = M;
  tasks.forEach((t, i) => {
    if (sch.start[i] < 0) { out.push(`unplaced ${i}`); return; }
    if (!M.courts[sch.court[i]].includes(t.kind)) out.push(`wrong court ${i}`);
    for (const [j, lag] of t.deps) if (sch.start[i] < sch.end[j] + lag) out.push(`rest ${j}->${i}`);
    if (M.lunch && t.dur <= 1800 && sch.start[i] < M.lunch[1] && sch.end[i] > M.lunch[0]) out.push(`lunch ${i}`);
    if (M.detach[i] && (sch.court[i] !== M.finalsCourt || sch.start[i] < M.finalsFrom!)) out.push(`final early ${i}`);
  });
  // never before the published time
  M.divisions.forEach((_, d) => {
    if (M.pubStart[d] >= 0 && sch.divStart[d] >= 0 && sch.divStart[d] < M.pubStart[d]) out.push(`before published ${d}`);
  });
  // one bout at a time on a court
  M.courts.forEach((_, c) => {
    const ts = tasks.map((_, i) => i).filter(i => sch.court[i] === c).sort((a, b) => sch.start[a] - sch.start[b]);
    for (let k = 1; k < ts.length; k++) if (sch.start[ts[k]] < sch.end[ts[k - 1]]) out.push(`overlap court ${c}`);
  });
  // categories that share a competitor never overlap, with the cross time between
  const span = M.divisions.map((_, d) => {
    const ts = M.divTasks[d];
    return [Math.min(...ts.map(i => sch.start[i])), Math.max(...ts.map(i => sch.end[i]))];
  });
  M.conflicts.forEach((cs, d) => cs.forEach(e => {
    if (e <= d) return;
    const [a0, a1] = span[d], [b0, b1] = span[e];
    if (a0 < b1 + M.cross && b0 < a1 + M.cross) out.push(`shared competitor ${d}/${e}`);
  }));
  // at most `cap` categories open on a court (finals on the main court aside)
  M.courts.forEach((_, c) => {
    const ev: [number, number][] = [];
    M.divisions.forEach((_, d) => {
      if (sch.courtOf[d] !== c) return;
      // A category waiting only for its final on the main court is not in progress on its own court.
      const ts = M.divTasks[d].filter(i => sch.court[i] === c && !M.detach[i]);
      if (!ts.length) return;
      ev.push([Math.min(...ts.map(i => sch.start[i])), 1], [Math.max(...ts.map(i => sch.end[i])), -1]);
    });
    ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let n = 0;
    for (const [, x] of ev) { n += x; if (n > M.cap) { out.push(`cap court ${c}`); break; } }
  });
  // poomsae first, venue-wide
  if (M.order === 'poomsaeFirst') {
    const pEnd = Math.max(-1, ...tasks.filter(t => t.kind === 'P').map(t => sch.end[t.id]));
    for (const t of tasks) if (t.kind === 'K' && pEnd >= 0 && sch.start[t.id] < pEnd + M.sw) out.push(`kyorugi early ${t.id}`);
  }
  return out;
}

/** A tournament: `k` kyorugi categories and `p` poomsae ones, some competitors in both. */
function sample(k: number, p: number, per: number, seed: number, tweak: (s: State) => State = x => x): State {
  const r = lcg(seed);
  let s = initialState();
  s = apply(s, { t: 'days', days: [{ ...defaultDay(), courts: 4, start: '09:00', lunchStart: '12:00', lunchMin: 45 }] });
  s = tweak(s);
  const cats: Category[] = [
    ...Array.from({ length: k }, (_, i) => ({ ...blankCategory(`k${i}`), name: `K${i}`, format: (i % 5 === 4 ? 'roundRobin' : 'bracket') as Category['format'] })),
    ...Array.from({ length: p }, (_, i) => ({ ...blankCategory(`p${i}`, 'P'), name: `P${i}`, format: (i % 3 === 2 ? 'bracket' : 'score') as Category['format'] })),
  ];
  s = apply(s, { t: 'categoriesAdded', categories: cats });
  const athletes = [], entries = [], assign: [string, string][] = [];
  let n = 0;
  for (const c of cats) {
    const size = c.format === 'roundRobin' ? 3 + Math.floor(r() * 3) : 2 + Math.floor(r() * per);
    for (let i = 0; i < size; i++) {
      const a = { ...blankAthlete(`a${n}`), name: `A${n}`, club: `club${Math.floor(r() * 6)}` };
      athletes.push(a);
      const e = { id: `e${n}`, event: c.event, type: 'single' as const, athleteIds: [a.id], label: '', categoryHint: '', withdrawn: false };
      entries.push(e);
      assign.push([e.id, c.id]);
      // about one in five kyorugi competitors also does poomsae
      if (c.event === 'K' && r() < 0.2 && p > 0) {
        const pc = cats[k + Math.floor(r() * p)];
        const e2 = { ...e, id: `e${n}p`, event: 'P' as const };
        entries.push(e2);
        assign.push([e2.id, pc.id]);
      }
      n++;
    }
  }
  s = apply(s, { t: 'import', source: 'test', athletes, entries });
  s = apply(s, { t: 'assign', changes: assign });
  return s;
}

test('bracket bouts: byes skipped, rounds chained, third place only with two real semi-finals', () => {
  let s = sample(1, 0, 1, 1);
  const ids = s.entries.map(e => e.id);
  const more = Array.from({ length: 4 }, (_, i) => ({ ...blankAthlete(`x${i}`), name: `X${i}` }));
  s = apply(s, { t: 'import', source: 't', athletes: more, entries: more.map(a => ({ id: `ex${a.id}`, event: 'K' as const, type: 'single' as const, athleteIds: [a.id], label: '', categoryHint: '', withdrawn: false })) });
  s = apply(s, { t: 'assign', changes: more.map(a => [`ex${a.id}`, 'k0'] as [string, string]) });
  const n = ids.length + 4;
  let M = buildModel(s, 'd1');
  assert.equal(M.tasks.length, n - 1);                   // a bracket of n has n - 1 bouts
  assert.ok(M.divisions[0].estimated);
  const finals = M.tasks.filter(t => t.final);
  assert.equal(finals.length, 1);
  s = apply(s, { t: 'settings', settings: { ...s.settings, thirdPlace: true } });
  M = buildModel(s, 'd1');
  assert.equal(M.tasks.filter(t => t.label.kind === 'third').length, n >= 4 ? 1 : 0);
  // With a draw, round one follows it.
  const members = s.entries.filter(e => s.assigned[e.id] === 'k0').map(e => e.id);
  s = apply(s, { t: 'draw', categoryId: 'k0', draw: { format: 'bracket', slots: drawBracket(members, [], new Map(), lcg(2)), locked: false } });
  M = buildModel(s, 'd1');
  assert.equal(M.divisions[0].estimated, false);
  assert.equal(M.tasks.filter(t => t.label.kind === 'bout').length, n - 1);
  // An entry that withdraws after the draw gives a walkover: one bout fewer.
  s = apply(s, { t: 'drawLocked', categoryId: 'k0', locked: true });
  s = apply(s, { t: 'withdrawn', entryId: members[0], withdrawn: true });
  M = buildModel(s, 'd1');
  assert.equal(M.tasks.filter(t => t.label.kind === 'bout').length, n - 2);
});

test('every plan the scheduler runs keeps the rules, for each order of events', () => {
  for (const order of ['poomsaeFirst', 'courtByCourt', 'parallel'] as const) {
    for (const seed of [1, 2, 3]) {
      // Odd seeds also mind seconds, which changes which bout a free court takes.
      const s = sample(14, 6, 12, seed, x => apply(x, { t: 'settings', settings: { ...x.settings, order, seconds: seed % 2 === 1 } }));
      const M = buildModel(s, 'd1');
      const sch = decode(M, quickPlan(M));
      assert.deepEqual(verify(M, sch), [], `${order} ${seed}`);
      assert.ok(sch.end_ > M.start);
    }
  }
});

test('poomsae-only and kyorugi-only courts, finals on the main court, and lunch', () => {
  const s = sample(10, 4, 10, 5, x => {
    const y = apply(x, { t: 'days', days: [{ ...x.days[0], courts: 4, poomsaeCourts: 1 }] });
    return apply(y, { t: 'settings', settings: { ...y.settings, order: 'parallel', mainFinals: true, mainFinalsFrom: '14:00' } });
  });
  const M = buildModel(s, 'd1');
  assert.deepEqual(M.courts, ['P', 'K', 'K', 'K']);
  assert.equal(M.finalsCourt, 1);
  const sch = decode(M, quickPlan(M));
  assert.deepEqual(verify(M, sch), []);
  for (const t of M.tasks) if (t.final && t.kind === 'K') { assert.equal(sch.court[t.id], 1); assert.ok(sch.start[t.id] >= 14 * 3600); }
});

test('poomsae finals wait for the main court only when the events run in parallel', () => {
  for (const order of ['poomsaeFirst', 'courtByCourt', 'parallel'] as const) {
    const s = sample(6, 6, 6, 11, x => apply(x, { t: 'settings', settings: { ...x.settings, order, mainFinals: true, mainFinalsFrom: '15:00' } }));
    const M = buildModel(s, 'd1');
    const pFinals = M.tasks.filter(t => t.final && t.kind === 'P');
    assert.ok(pFinals.length > 0);
    assert.equal(pFinals.every(t => M.detach[t.id]), order === 'parallel', order);
    assert.ok(M.tasks.filter(t => t.final && t.kind === 'K').every(t => M.detach[t.id]));
    assert.deepEqual(verify(M, decode(M, quickPlan(M))), [], order);
  }
});

test('annealing never makes the day longer than the quick plan, and keeps the rules', () => {
  const s = sample(24, 8, 14, 9);
  const M = buildModel(s, 'd1');
  const q = quickPlan(M);
  const qEnd = decode(M, q).end_;
  const res = anneal(M, q, 1500, lcg(4));
  assert.ok(res.schedule.end_ <= qEnd);
  assert.ok(res.evals > 50);
  assert.deepEqual(verify(M, res.schedule), []);
});

test('annealing shares the work between courts that do not decide the end of the day', () => {
  // Two poomsae courts beside four kyorugi courts that run until the evening: the poomsae courts do not
  // decide the end of the day, so without more to go on the search left one of them idle from early on.
  let s = sample(30, 8, 12, 11, x => {
    x = apply(x, { t: 'settings', settings: { ...x.settings, order: 'parallel' } });
    return apply(x, { t: 'days', days: [{ ...x.days[0], courts: 6, poomsaeCourts: 2 }] });
  });
  // No one in both events, so nothing holds a poomsae category back.
  for (const e of s.entries) if (e.event === 'P' && e.id.endsWith('p')) s = apply(s, { t: 'withdrawn', entryId: e.id, withdrawn: true });
  const M = buildModel(s, 'd1');
  const P = M.courts.map((_, c) => c).filter(c => M.courts[c] === 'P');
  assert.equal(P.length, 2);
  const limit = 1.5 * Math.max(...M.divisions.filter(d => d.kind === 'P').map(d => d.work));
  const q = quickPlan(M);
  const qEnd = decode(M, q).end_;
  for (const seed of [1, 2, 3]) {
    // A clock that counts steps, so the search goes as far on a slow or busy machine as on a fast one.
    let step = 0;
    const { schedule: sch } = anneal(M, q, 2000, lcg(seed), () => step++);
    assert.ok(sch.end_ <= qEnd);
    assert.deepEqual(verify(M, sch), []);
    const work = P.map(c => M.tasks.reduce((a, t, i) => a + (sch.court[i] === c ? t.dur : 0), 0));
    const ends = P.map(c => sch.courtEnd[c]);
    const gap = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
    assert.ok(gap(work) <= limit, `work ${work.map(x => Math.round(x / 60))} (seed ${seed})`);
    assert.ok(gap(ends) <= limit, `ends ${ends.map(clock)} (seed ${seed})`);
  }
});

test('a plan missing categories schedules the rest; another day is separate', () => {
  let s = sample(6, 0, 6, 3);
  s = apply(s, { t: 'days', days: [s.days[0], { ...defaultDay('d2'), start: '10:00' }] });
  s = apply(s, { t: 'category', category: { ...s.categories[5], dayId: 'd2' } });
  const M = buildModel(s, 'd1');
  assert.equal(M.divisions.length, 5);
  const sch = decode(M, [[0, 1], [2], [], []]);
  assert.ok(sch.divStart[0] >= 0 && sch.divStart[3] < 0);
  const M2 = buildModel(s, 'd2');
  assert.equal(M2.divisions.length, 1);
  assert.equal(decode(M2, quickPlan(M2)).divStart[0], 10 * 3600);
  void DEFAULT_SETTINGS;
});

test('plan actions: the day own categories only, one list per court, kept true when things change', () => {
  let s = sample(4, 0, 4, 7);
  s = apply(s, { t: 'days', days: [s.days[0], { ...defaultDay('d2') }] });
  const plan = { how: 'hand' as const, courts: [['k0', 'k1'], ['k2'], ['k3'], []] };
  s = apply(s, { t: 'plan', dayId: 'd1', plan });
  // A category moved to the second day leaves the first day's plan.
  s = apply(s, { t: 'category', category: { ...s.categories[1], dayId: 'd2' } });
  assert.deepEqual(s.plans.d1.courts, [['k0'], ['k2'], ['k3'], []]);
  // Fewer courts: the last court's categories come off the plan.
  s = apply(s, { t: 'days', days: [{ ...s.days[0], courts: 2 }, s.days[1]] });
  assert.deepEqual(s.plans.d1.courts, [['k0'], ['k2']]);
});

/** Publishes the day as the quick plan has it, and saves that plan. */
function published(s: State): State {
  const M = buildModel(s, 'd1');
  const o = quickPlan(M);
  s = apply(s, { t: 'plan', dayId: 'd1', plan: { courts: toIds(M, o), how: 'auto' } });
  return apply(s, { t: 'publish', dayId: 'd1', at: '2026-12-03 18:00', times: publishTimes(M, decode(M, o)) });
}

test('publish: numbered versions, withdrawn and published again, refused when wrong', () => {
  let s = published(sample(6, 2, 6, 21));
  assert.equal(s.published.d1.version, 1);
  const times = s.published.d1.times;
  assert.equal(Object.keys(times).length, buildModel(s, 'd1').divisions.length);
  assert.ok(check(s, { t: 'publish', dayId: 'd1', at: 'x', times: { k0: { court: 9, start: 0, end: 1 } } }));
  assert.ok(check(s, { t: 'publish', dayId: 'd1', at: 'x', times: { nope: { court: 0, start: 0, end: 1 } } }));
  assert.ok(check(s, { t: 'publish', dayId: 'd1', at: 'x', times: {} }));
  s = apply(s, { t: 'unpublish', dayId: 'd1' });
  assert.equal(buildModel(s, 'd1').pubStart.every(x => x < 0), true);
  assert.ok(check(s, { t: 'unpublish', dayId: 'd1' }));
  s = apply(s, { t: 'publish', dayId: 'd1', at: 'y', times });
  assert.equal(s.published.d1.version, 2);
  assert.equal(s.published.d1.off, undefined);
  // A removed day takes its publication with it.
  s = apply(s, { t: 'days', days: [s.days[0], { ...defaultDay('d2') }] });
  s = apply(s, { t: 'category', category: { ...s.categories[5], dayId: 'd2' } });
  const a = { t: 'publish' as const, dayId: 'd2', at: 'z', times: { k5: { court: 0, start: 36000, end: 39600 } } };
  assert.equal(check(s, a), null);
  s = apply(s, a);
  assert.equal(s.published.d2.version, 1);
  s = apply(s, { t: 'days', days: [s.days[0]] });
  assert.equal(s.published.d2, undefined);
});

test('published: the same plan gives the same times, and nothing starts earlier after withdrawals', () => {
  let s = published(sample(14, 6, 12, 23));
  let M = buildModel(s, 'd1');
  const same = decode(M, toOrders(M, s.plans.d1.courts));
  assert.deepEqual(drift(M, same), { later: 0, moved: 0, changed: 0, maxLate: 0 });
  // Half the entries of every other category withdraw: those categories get shorter.
  const ws = s.entries.filter((_, i) => i % 4 === 0).map(e => ({ t: 'withdrawn' as const, entryId: e.id, withdrawn: true }));
  for (const w of ws) s = apply(s, w);
  M = buildModel(s, 'd1');
  const sch = decode(M, toOrders(M, s.plans.d1.courts));
  assert.deepEqual(verify(M, sch), []);
  const r = anneal(M, quickPlan(M), 800, lcg(5));
  assert.deepEqual(verify(M, r.schedule), []);
});

test('re-making after publishing keeps the published times better than planning afresh', () => {
  let s = published(sample(16, 4, 10, 29));
  // Late entries: a few categories grow.
  const extra = Array.from({ length: 12 }, (_, i) => ({ ...blankAthlete(`late${i}`), name: `L${i}`, club: 'late' }));
  const es = extra.map((a, i) => ({ id: `el${i}`, event: 'K' as const, type: 'single' as const, athleteIds: [a.id], label: '', categoryHint: '', withdrawn: false }));
  s = apply(s, { t: 'import', source: 't', athletes: extra, entries: es });
  s = apply(s, { t: 'assign', changes: es.map((e, i) => [e.id, `k${i % 3}`] as [string, string]) });
  const M = buildModel(s, 'd1');
  const kept = anneal(M, quickPlan(M), 1500, lcg(7));
  const fresh = buildModel({ ...s, published: {} }, 'd1');
  const free = anneal(fresh, quickPlan(fresh), 1500, lcg(7));
  const dKept = drift(M, kept.schedule), dFree = drift(M, free.schedule);
  assert.deepEqual(verify(M, kept.schedule), []);
  assert.ok(dKept.later + 600 * dKept.moved <= dFree.later + 600 * dFree.moved, JSON.stringify({ dKept, dFree }));
  assert.ok(dKept.moved <= 2, JSON.stringify(dKept));
});

test('a published final on the main court never moves earlier; finals are in the publication', () => {
  let s = sample(8, 0, 10, 31, x => apply(x, { t: 'settings', settings: { ...x.settings, events: 'K', mainFinals: true, mainFinalsFrom: '13:00' } }));
  s = published(s);
  const times = s.published.d1.times;
  const brackets = s.categories.filter(c => c.format === 'bracket' && times[c.id]).map(c => times[c.id]);
  assert.ok(brackets.length > 3);
  assert.ok(brackets.every(x => x.final && x.final.court === 0 && x.final.start >= 13 * 3600), JSON.stringify(brackets));
  assert.ok(s.categories.filter(c => c.format === 'roundRobin' && times[c.id]).every(c => !times[c.id].final));
  // Withdrawals make every category shorter; the finals still wait for their published times.
  for (const e of s.entries.filter((_, i) => i % 3 === 0)) s = apply(s, { t: 'withdrawn', entryId: e.id, withdrawn: true });
  const M = buildModel(s, 'd1');
  const sch = decode(M, toOrders(M, s.plans.d1.courts));
  assert.deepEqual(verify(M, sch), []);
  M.divisions.forEach((d, i) => {
    const f = M.divTasks[i].find(x => M.tasks[x].final && M.tasks[x].label.kind === 'bout');
    if (f !== undefined && sch.start[f] >= 0 && times[d.catId]?.final) assert.ok(sch.start[f] >= times[d.catId].final!.start);
  });
});
