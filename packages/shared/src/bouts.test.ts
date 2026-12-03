import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boutNo, dayTimetable, firstBout } from './bouts.ts';
import { apply, initialState } from './state.ts';
import { blankAthlete } from './entries.ts';
import { blankCategory } from './categories.ts';
import { defaultDay } from './settings.ts';
import { drawBracket } from './draw.ts';
import { buildModel, quickPlan, toIds } from './schedule.ts';

const lcg = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** Two drawn brackets (11 and 6 entries) and a round robin of 4, on two courts, with a third-place bout. */
function day() {
  let s = initialState();
  s = apply(s, { t: 'settings', settings: { ...s.settings, events: 'K', thirdPlace: true } });
  s = apply(s, { t: 'days', days: [{ ...defaultDay(), courts: 2 }] });
  s = apply(s, { t: 'categoriesAdded', categories: [
    { ...blankCategory('a'), name: 'A' }, { ...blankCategory('b'), name: 'B' }, { ...blankCategory('c'), name: 'C', format: 'roundRobin' },
  ] });
  const sizes: [string, number][] = [['a', 11], ['b', 6], ['c', 4]];
  for (const [cid, n] of sizes) {
    const athletes = Array.from({ length: n }, (_, i) => ({ ...blankAthlete(`${cid}${i}`), name: `${cid}${i}`, club: `club${i % 3}` }));
    const entries = athletes.map(a => ({ id: `e${a.id}`, event: 'K' as const, type: 'single' as const, athleteIds: [a.id], label: '', categoryHint: '', withdrawn: false }));
    s = apply(s, { t: 'import', source: 't', athletes, entries });
    s = apply(s, { t: 'assign', changes: entries.map(e => [e.id, cid] as [string, string]) });
    const ids = entries.map(e => e.id);
    s = apply(s, { t: 'draw', categoryId: cid, draw: cid === 'c' ? { format: 'roundRobin', slots: ids, locked: true } : { format: 'bracket', slots: drawBracket(ids, [], new Map(), lcg(n)), locked: true } });
  }
  const M = buildModel(s, 'd1');
  return apply(s, { t: 'plan', dayId: 'd1', plan: { courts: toIds(M, quickPlan(M)), how: 'auto' } });
}

test('bout numbers run 1, 2, 3 ... on each court in order of start', () => {
  const tt = dayTimetable(day(), 'd1')!;
  assert.equal(tt.bouts.length, tt.M.tasks.length);
  for (const c of [0, 1]) {
    const on = tt.bouts.filter(b => b.court === c);
    on.forEach((b, i) => { assert.equal(b.no, i + 1); if (i) assert.ok(on[i - 1].start <= b.start); });
  }
  assert.equal(boutNo({ court: 1, no: 15 }), '2-15');
  assert.equal(dayTimetable({ ...day(), plans: {} }, 'd1'), null);
});

test('each entry comes in once; winners and losers come from earlier bouts', () => {
  const s = day();
  const tt = dayTimetable(s, 'd1')!;
  for (const cid of ['a', 'b']) {
    const mine = tt.bouts.filter(b => b.catId === cid);
    const entries = mine.flatMap(b => b.feeds.filter(f => f.k === 'entry').map(f => (f as { id: string }).id));
    assert.equal(new Set(entries).size, entries.length);
    assert.equal(entries.length, cid === 'a' ? 11 : 6);
    for (const b of mine) for (const f of b.feeds) {
      if (f.k === 'win' || f.k === 'lose') assert.ok(tt.byTask[f.task]!.end <= b.start);
      assert.notEqual(f.k, 'tbd');
    }
    assert.equal(mine.filter(b => b.label.kind === 'third').length, 1);
  }
  // A bye's first bout is in round two.
  const a = tt.M.divisions.findIndex(d => d.catId === 'a');
  const byeEntry = s.draws.a.slots.find((x, i, all) => x !== null && all[i ^ 1] === null)!;
  const fb = firstBout(tt, byeEntry)!;
  assert.equal(fb.div, a);
  assert.equal((fb.label as { round: number }).round, 2);
  // Round robin: every pair once.
  assert.equal(tt.bouts.filter(b => b.catId === 'c').length, 6);
});
