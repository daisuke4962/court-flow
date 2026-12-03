import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildModel, decode, quickPlan, toIds, toOrders, publishTimes, PACE_MIN_SAMPLES, type Model, type Schedule } from './schedule.ts';
import { apply, check, initialState, type State } from './state.ts';
import { blankAthlete } from './entries.ts';
import { blankCategory, type Category } from './categories.ts';
import { defaultDay } from './settings.ts';
import { drawBracket } from './draw.ts';
import { categoryBouts } from './results.ts';
import { boutNumbers, dayKey, dayTimetable, numberBouts } from './bouts.ts';
import { forecast } from './forecast.ts';
import { courtQueues, performers, waitAlerts } from './waiting.ts';
import { DEFAULT_SETTINGS } from './settings.ts';

const lcg = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** A day of kyorugi brackets and poomsae by score, all drawn and confirmed, with a plan. */
function day(k: number, p: number, seed: number): State {
  const r = lcg(seed);
  let s = initialState();
  s = apply(s, { t: 'days', days: [{ ...defaultDay(), id: 'd1', courts: 4, start: '09:00' }] });
  const cats: Category[] = [
    ...Array.from({ length: k }, (_, i) => ({ ...blankCategory(`k${i}`), name: `K${i}`, format: 'bracket' as const })),
    ...Array.from({ length: p }, (_, i) => ({ ...blankCategory(`p${i}`, 'P'), name: `P${i}`, format: 'score' as const })),
  ];
  s = apply(s, { t: 'categoriesAdded', categories: cats });
  const athletes = [], entries = [], assign: [string, string][] = [];
  let n = 0;
  for (const c of cats) {
    const size = 2 + Math.floor(r() * 12);
    for (let i = 0; i < size; i++, n++) {
      athletes.push({ ...blankAthlete(`a${n}`), name: `A${n}`, club: `club${Math.floor(r() * 6)}` });
      entries.push({ id: `e${n}`, event: c.event, type: 'single' as const, athleteIds: [`a${n}`], label: '', categoryHint: '', withdrawn: false });
      assign.push([`e${n}`, c.id] as [string, string]);
    }
  }
  s = apply(s, { t: 'import', source: 't', athletes, entries });
  s = apply(s, { t: 'assign', changes: assign });
  for (const c of cats) {
    const ids = assign.filter(([, cid]) => cid === c.id).map(([e]) => e);
    const slots = c.format === 'bracket' ? drawBracket(ids, [], new Map(), lcg(ids.length + 7)) : ids;
    s = apply(s, { t: 'draw', categoryId: c.id, draw: { format: c.format, slots, locked: true } });
  }
  const M = buildModel(s, 'd1');
  return apply(s, { t: 'plan', dayId: 'd1', plan: { courts: toIds(M, quickPlan(M)), how: 'auto' } });
}

const ok = (s: State, a: Parameters<typeof apply>[1]) => { const r = check(s, a); assert.equal(r, null, JSON.stringify(r)); return apply(s, a); };

/**
 * Plays the day as planned up to `until`, every bout taking `factor` times as long as planned (the gaps
 * between results on a court grow by it), the upper side winning. Returns the state and the time reached.
 */
function play(s: State, until: number, factor: number): State {
  const M = buildModel(s, 'd1');
  const sch = decode(M, toOrders(M, s.plans.d1.courts));
  const order = M.tasks.map(t => t.id).filter(i => sch.start[i] >= 0 && sch.end[i] <= until).sort((a, b) => sch.end[a] - sch.end[b]);
  for (const i of order) {
    const t = M.tasks[i];
    const at = Math.round(M.start + (sch.end[i] - M.start) * factor);
    const catId = M.divisions[t.div].catId;
    if (t.label.kind === 'score') {
      for (const id of s.draws[catId].slots) if (id) s = ok(s, { t: 'score', categoryId: catId, entryId: id, score: 7 + (id.length % 3) / 10, at });
    } else {
      const b = categoryBouts(s, catId)!.bouts.find(x => x.task.id === t.id)!;
      s = ok(s, { t: 'result', categoryId: catId, bout: b.key, result: { winner: b.sides[0]!, method: 'pts', at } });
    }
  }
  return s;
}

/** The rules a live schedule keeps: one bout at a time per court, fought bouts where they were. */
function liveProblems(M: Model, sch: Schedule): string[] {
  const out: string[] = [];
  M.tasks.forEach((t, i) => {
    if (sch.start[i] < 0) { out.push(`unplaced ${i}`); return; }
    if (M.done[i] >= 0 && sch.end[i] !== M.done[i]) out.push(`fought bout moved ${i}`);
    if (M.done[i] < 0 && M.now >= 0 && sch.start[i] < M.now) out.push(`before now ${i}`);
    for (const [j, lag] of t.deps) if (M.done[i] < 0 && sch.start[i] < sch.end[j] + lag) out.push(`rest ${j}->${i}`);
  });
  M.courts.forEach((_, c) => {
    const ts = M.tasks.map((_, i) => i).filter(i => sch.court[i] === c && M.done[i] < 0).sort((a, b) => sch.start[a] - sch.start[b]);
    for (let k = 1; k < ts.length; k++) if (sch.start[ts[k]] < sch.end[ts[k - 1]]) out.push(`overlap court ${c}`);
  });
  return out;
}

test('on the day: fought bouts stay at their times, the rest start from now, at the pace seen', () => {
  let s = day(24, 6, 3);
  const M0 = buildModel(s, 'd1');
  const plan0 = decode(M0, toOrders(M0, s.plans.d1.courts));
  s = play(s, M0.start + 2 * 3600, 1.2);
  const now = M0.start + Math.round(2.4 * 3600);
  const M = buildModel(s, 'd1', { now });
  const fought = M.done.filter(x => x >= 0).length;
  assert.ok(fought > 10, `fought ${fought}`);
  assert.ok(M.pace.nK >= PACE_MIN_SAMPLES);
  assert.ok(Math.abs(M.pace.K - 1.2) < 0.05, `pace ${M.pace.K}`);
  const sch = decode(M, toOrders(M, s.plans.d1.courts));
  assert.deepEqual(liveProblems(M, sch), []);
  // Later than the plan, since everything has taken longer.
  assert.ok(sch.end_ > plan0.end_);
  // Without the time now (a printed sheet): fought bouts are fixed, the pace is not used.
  const Mp = buildModel(s, 'd1');
  assert.equal(Mp.pace.K, 1);
  assert.equal(Mp.done.filter(x => x >= 0).length, fought);
  // A started category stays on its court.
  const started = M.divisions.findIndex((_, d) => M.divTasks[d].some(i => M.done[i] >= 0) && M.divTasks[d].some(i => M.done[i] < 0));
  if (started >= 0) assert.equal(M.eligible[started].length, 1);
});

test('bout numbers stay once published: a moved category takes the next numbers on its new court', () => {
  let s = day(8, 2, 5);
  let M = buildModel(s, 'd1');
  let sch = decode(M, toOrders(M, s.plans.d1.courts));
  const first = numberBouts(M, sch);
  s = ok(s, { t: 'publish', dayId: 'd1', at: 'x', times: publishTimes(M, sch), nos: boutNumbers(M, first.byTask) });
  const old = s.published.d1.nos!;
  // Move the last category of court 1 to the front of court 2.
  const courts = s.plans.d1.courts.map(l => [...l]);
  const moved = courts[0].pop()!;
  courts[1].unshift(moved);
  s = ok(s, { t: 'plan', dayId: 'd1', plan: { courts, how: 'hand' } });
  const tt = dayTimetable(s, 'd1')!;
  const top2 = Math.max(...Object.values(old).filter(([c]) => c === 1).map(([, n]) => n));
  for (const b of tt.bouts) {
    const k = old[dayKey(tt.M, b.task)];
    if (b.catId === moved) { assert.equal(b.court, 1); assert.ok(b.no > top2, `${b.no} > ${top2}`); }
    else if (k[0] === b.court) assert.deepEqual([b.court, b.no], k);
  }
  // No number twice.
  const all = tt.bouts.map(b => `${b.court}-${b.no}`);
  assert.equal(new Set(all).size, all.length);
  // Numbers must be on the day's courts, and given once.
  assert.ok(check(s, { t: 'publish', dayId: 'd1', at: 'y', times: s.published.d1.times, nos: { a: [9, 1] } }));
  assert.ok(check(s, { t: 'publish', dayId: 'd1', at: 'y', times: s.published.d1.times, nos: { a: [0, 1], b: [0, 1] } }));
});

test('time ranges: around the expected times, wider later in the day, fought bouts not in them', () => {
  let s = day(40, 10, 9);
  const M0 = buildModel(s, 'd1');
  s = play(s, M0.start + 3600, 1);
  const M = buildModel(s, 'd1', { now: M0.start + 3600 });
  const orders = toOrders(M, s.plans.d1.courts);
  const sch = decode(M, orders);
  const t0 = performance.now();
  const f = forecast(M, orders, 100, lcg(4));
  const ms = performance.now() - t0;
  assert.ok(f.end.lo <= sch.end_ + 600 && sch.end_ - 600 <= f.end.hi, `${f.end.lo} ${sch.end_} ${f.end.hi}`);
  assert.ok(f.end.hi > f.end.lo);
  M.tasks.forEach((_, i) => { if (M.done[i] >= 0) assert.equal(f.start[i].lo, -1); });
  // Later bouts are less sure.
  const open = M.tasks.map(t => t.id).filter(i => M.done[i] < 0).sort((a, b) => sch.start[a] - sch.start[b]);
  const w = (i: number) => f.start[i].hi - f.start[i].lo;
  const early = open.slice(0, 10).reduce((a, i) => a + w(i), 0), late = open.slice(-10).reduce((a, i) => a + w(i), 0);
  assert.ok(late > early, `${early} ${late}`);
  console.log(`forecast: ${M.tasks.length} bouts, 100 runs in ${ms.toFixed(0)} ms`);
});

test("waiting: each court's next bouts, who has come, who is on another court, and alerts", () => {
  let s = day(16, 4, 11);
  const M0 = buildModel(s, 'd1');
  s = play(s, M0.start + 3600, 1);
  const now = M0.start + 3600;
  const tt = dayTimetable(s, 'd1', now)!;
  const qs = courtQueues(s, tt, 4);
  assert.equal(qs.length, 4);
  for (const q of qs) {
    q.forEach((it, k) => { assert.equal(it.ahead, k); assert.ok(it.ready.every(r => r === 'missing' || r === 'tbd' || r === 'elsewhere')); });
    for (let k = 1; k < q.length; k++) assert.ok(q[k].start >= q[k - 1].start);
  }
  const it = qs.flat().find(x => x.sides[0] && x.ready[0] === 'missing')!;
  assert.ok(it);
  const id = it.sides[0]!;
  // Arrive, and take it back.
  assert.ok(check(s, { t: 'arrived', categoryId: it.catId, bout: it.key, entryId: id, here: false, at: now }), 'nothing to take back');
  assert.ok(check(s, { t: 'arrived', categoryId: it.catId, bout: it.key, entryId: 'nobody', here: true, at: now }), 'not in the bout');
  let s2 = ok(s, { t: 'arrived', categoryId: it.catId, bout: it.key, entryId: id, here: true, at: now });
  const again = courtQueues(s2, dayTimetable(s2, 'd1', now)!, 4).flat().find(x => x.catId === it.catId && x.key === it.key && x.sides[0] === id)!;
  assert.equal(again.ready[0], 'here');
  s2 = ok(s2, { t: 'arrived', categoryId: it.catId, bout: it.key, entryId: id, here: false, at: now });
  assert.deepEqual(s2.arrivals, {});
  // Alerts: competitors not there yet, close to their bout.
  const al = waitAlerts(qs, 2);
  assert.ok(al.length > 0 && al.every(x => x.ahead <= 2 && x.ready.includes('missing')));
  assert.deepEqual(waitAlerts(qs, 0), []);
  assert.ok(waitAlerts(qs, 2, now).every(x => x.start - now <= 20 * 60));
  assert.deepEqual(waitAlerts(qs, 2, now - 3 * 3600), []);
  // A poomsae group comes one performer at a time.
  const p = qs.flat().filter(x => x.bout.label.kind === 'score');
  for (const x of p) assert.ok(performers(s, x.catId).includes(x.sides[0]!));
  // An athlete in the bout on now on one court is "elsewhere" for a bout on another.
  const onNow = qs[0][0].sides[0]!;
  const athlete = s.entries.find(e => e.id === onNow)!.athleteIds[0];
  const far = qs[1].find(x => x.ahead > 0 && x.sides[0])!;
  const s3 = { ...s, entries: s.entries.map(e => (e.id === far.sides[0] ? { ...e, athleteIds: [...e.athleteIds, athlete] } : e)) };
  const farNow = courtQueues(s3, tt, 4)[1][far.ahead];
  assert.equal(farNow.ready[0], 'elsewhere');
  let s5 = ok(s, { t: 'arrived', categoryId: it.catId, bout: it.key, entryId: id, here: true, at: now });
  assert.ok(s5.arrivals[it.catId]);
  // Old settings without the new fields still apply, with defaults.
  const { callAhead: _c, waitAhead: _w, alertAhead: _a, ...old } = s5.settings;
  s5 = ok(s5, { t: 'settings', settings: old as typeof s5.settings });
  assert.equal(s5.settings.callAhead, DEFAULT_SETTINGS.callAhead);
});

test('a bout fought out of the planned order (kyorugi before the poomsae are over) leaves nothing unplaced', () => {
  for (const seed of [2, 6, 13]) {
    let s = day(10, 6, seed);
    s = ok(s, { t: 'settings', settings: { ...s.settings, events: 'KP', order: 'poomsaeFirst' } });
    // A competitor in both events: the kyorugi category and the poomsae one now wait for each other.
    const M0 = buildModel(s, 'd1');
    const k = M0.divisions.findIndex((d, i) => d.kind === 'K' && M0.divTasks[i].length >= 3), p = M0.divisions.findIndex(d => d.kind === 'P');
    const kEntry = s.entries.find(e => s.assigned[e.id] === M0.divisions[k].catId)!;
    const pEntry = s.entries.find(e => s.assigned[e.id] === M0.divisions[p].catId)!;
    s = { ...s, entries: s.entries.map(e => (e.id === pEntry.id ? { ...e, athleteIds: [...e.athleteIds, ...kEntry.athleteIds] } : e)) };
    // HQ runs that kyorugi category's first bout early.
    const cb = categoryBouts(s, M0.divisions[k].catId)!.bouts.find(b => b.sides.every(x => x))!;
    s = ok(s, { t: 'result', categoryId: M0.divisions[k].catId, bout: cb.key, result: { winner: cb.sides[0]!, method: 'pts', at: M0.start + 600 } });
    const M = buildModel(s, 'd1', { now: M0.start + 900 });
    const sch = decode(M, toOrders(M, s.plans.d1.courts));
    assert.deepEqual(M.tasks.filter(t => sch.start[t.id] < 0).map(t => t.id), [], `seed ${seed}`);
  }
});

test('view-only pages get no birth dates, weights or seeds, and no names when they are hidden', async () => {
  const { publicState } = await import('./public.ts');
  let s = day(4, 2, 21);
  s = { ...s, athletes: s.athletes.map(a => ({ ...a, birth: '2015-04-01', weight: 30, rank: '3級', kana: 'たろう', note: 'x' })), seeds: { k0: ['e0'] } };
  const inside = publicState(s, true);
  assert.ok(inside.athletes.every(a => a.name && a.club !== undefined && !a.birth && a.weight === null && !a.rank && !a.note));
  assert.deepEqual(inside.seeds, {});
  const outside = publicState(s, false);
  assert.ok(outside.athletes.every(a => a.name === '' && a.kana === ''));
  // The timetable and the queues come out the same: nothing they need was taken away.
  const now = buildModel(s, 'd1').start + 1800;
  const a = dayTimetable(s, 'd1', now)!, b = dayTimetable(outside, 'd1', now)!;
  assert.deepEqual(a.bouts.map(x => [x.court, x.no, x.start]), b.bouts.map(x => [x.court, x.no, x.start]));
  assert.deepEqual(courtQueues(s, a, 3).map(q => q.map(x => x.sides)), courtQueues(outside, b, 3).map(q => q.map(x => x.sides)));
});
