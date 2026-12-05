import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankAthlete, type Entry } from './entries.ts';
import { blankCategory } from './categories.ts';
import { publicState } from './public.ts';
import { receptionCounts, receptionRows, weighCheck } from './reception.ts';
import { apply, check, initialState, type Action, type State } from './state.ts';

const run = (s: State, ...as: Action[]) => as.reduce((x, a) => {
  const why = check(x, a);
  assert.equal(why, null, `${a.t}: ${JSON.stringify(why)}`);
  return apply(x, a);
}, s);

const single = (id: string, ev: 'K' | 'P', who: string): Entry => ({ id, event: ev, type: 'single', athleteIds: [who], label: '', categoryHint: '', withdrawn: false });

function sample() {
  const k = { ...blankCategory('k37', 'K'), name: '-37kg', weightOver: 33, weightUpTo: 37 };
  const p = { ...blankCategory('p1', 'P'), name: 'P' };
  return run(initialState(),
    { t: 'import', source: 'x', athletes: [
      { ...blankAthlete('a1'), name: '青木', kana: 'あおき', club: 'B道場' },
      { ...blankAthlete('a2'), name: '石田', kana: 'いしだ', club: 'A道場' },
      { ...blankAthlete('a3'), name: '上田', kana: 'うえだ', club: 'A道場' },
    ], entries: [single('e1', 'K', 'a1'), single('e2', 'P', 'a1'), single('e3', 'K', 'a2'), single('e4', 'P', 'a3')] },
    { t: 'categoriesAdded', categories: [k, p] },
    { t: 'assign', changes: [['e1', 'k37'], ['e2', 'p1'], ['e3', 'k37'], ['e4', 'p1']] },
  );
}

test('a weight against a category: the upper limit allows the tolerance, the lower does not', () => {
  const c = { ...blankCategory('c'), weightOver: 33, weightUpTo: 37 };
  assert.deepEqual(weighCheck(c, 37, 0), { weigh: 'ok', off: 0 });
  assert.deepEqual(weighCheck(c, 37.4, 0), { weigh: 'over', off: 0.4 });
  assert.deepEqual(weighCheck(c, 37.4, 0.5), { weigh: 'ok', off: 0 });
  assert.deepEqual(weighCheck(c, 33, 0.5), { weigh: 'under', off: 0 });
  assert.equal(weighCheck({ ...c, weightOver: null }, 20, 0).weigh, 'ok');
});

test('reception lists the day by club, and weighs only where the tournament weighs', () => {
  let s = sample();
  let rows = receptionRows(s, 'd1');
  assert.deepEqual(rows.map(r => r.athlete.id), ['a2', 'a3', 'a1']);
  assert.ok(rows.every(r => r.weigh === 'none'));
  s = run(s, { t: 'settings', settings: { ...s.settings, weighIn: true } });
  rows = receptionRows(s, 'd1');
  assert.deepEqual(rows.map(r => r.weigh), ['todo', 'none', 'todo']);

  s = run(s,
    { t: 'checkin', dayId: 'd1', athleteId: 'a3', here: true, at: 30000 },
    { t: 'checkin', dayId: 'd1', athleteId: 'a2', here: true, at: 30100, kg: 38.2 },
    { t: 'checkin', dayId: 'd1', athleteId: 'a1', here: true, at: 30200, kg: 36.5 },
  );
  rows = receptionRows(s, 'd1');
  assert.deepEqual(rows.map(r => [r.weigh, r.off]), [['over', 1.2], ['none', 0], ['ok', 0]]);
  assert.deepEqual(receptionCounts(rows), { total: 3, here: 3, toWeigh: 2, weighed: 2, off: 1 });

  // Weighed again: the arrival time stays, the weight changes. Leaving the weight out keeps it.
  s = run(s, { t: 'checkin', dayId: 'd1', athleteId: 'a2', here: true, at: 31000, kg: 37 });
  assert.deepEqual(s.checkins.d1.a2, { at: 30100, kg: 37 });
  s = run(s, { t: 'checkin', dayId: 'd1', athleteId: 'a2', here: true, at: 31100 });
  assert.deepEqual(s.checkins.d1.a2, { at: 30100, kg: 37 });
  s = run(s, { t: 'checkin', dayId: 'd1', athleteId: 'a2', here: true, at: 31200, kg: null });
  assert.deepEqual(s.checkins.d1.a2, { at: 30100 });

  // HQ lets a weight outside the category stand; weighing again clears that.
  s = run(s, { t: 'checkin', dayId: 'd1', athleteId: 'a2', here: true, at: 31250, kg: 38 });
  s = run(s, { t: 'checkin', dayId: 'd1', athleteId: 'a2', here: true, at: 31260, allow: true });
  assert.deepEqual(s.checkins.d1.a2, { at: 30100, kg: 38, allowed: true });
  assert.equal(receptionRows(s, 'd1')[0].weigh, 'allowed');
  assert.equal(receptionCounts(receptionRows(s, 'd1')).off, 0);
  s = run(s, { t: 'checkin', dayId: 'd1', athleteId: 'a2', here: true, at: 31270 });
  assert.equal(s.checkins.d1.a2.allowed, true);
  s = run(s, { t: 'checkin', dayId: 'd1', athleteId: 'a2', here: true, at: 31280, kg: 38.1 });
  assert.equal(s.checkins.d1.a2.allowed, undefined);
  assert.notEqual(check(s, { t: 'checkin', dayId: 'd1', athleteId: 'a2', here: true, at: 1, kg: 38, allow: true }), null);

  // Taken back; a withdrawn entry leaves the list, and a removed athlete takes their record along.
  s = run(s, { t: 'checkin', dayId: 'd1', athleteId: 'a3', here: false, at: 31300 });
  assert.equal(s.checkins.d1.a3, undefined);
  s = run(s, { t: 'withdrawn', entryId: 'e4', withdrawn: true });
  assert.deepEqual(receptionRows(s, 'd1').map(r => r.athlete.id), ['a2', 'a1']);
  s = run(s, { t: 'athleteRemoved', id: 'a1' });
  assert.equal(s.checkins.d1.a1, undefined);
});

test('reception refuses what it cannot record, and the public pages never see it', () => {
  let s = sample();
  const bad = (a: Action) => assert.notEqual(check(s, a), null, JSON.stringify(a));
  bad({ t: 'checkin', dayId: 'nope', athleteId: 'a1', here: true, at: 1 });
  bad({ t: 'checkin', dayId: 'd1', athleteId: 'nope', here: true, at: 1 });
  bad({ t: 'checkin', dayId: 'd1', athleteId: 'a1', here: true, at: 1, kg: 5 });
  bad({ t: 'checkin', dayId: 'd1', athleteId: 'a1', here: true, at: 1, kg: 36.123 });
  bad({ t: 'checkin', dayId: 'd1', athleteId: 'a1', here: false, at: 1 });
  s = run(s, { t: 'checkin', dayId: 'd1', athleteId: 'a1', here: true, at: 1, kg: 36.15 });
  bad({ t: 'checkin', dayId: 'd1', athleteId: 'a1', here: false, at: 1, kg: null });
  assert.deepEqual(publicState(s, true).checkins, {});
  // A tolerance is in tenths of a kilogram, up to 5.
  for (const w of [0.3, 1.5, 5]) assert.equal(check(s, { t: 'settings', settings: { ...s.settings, weighTolerance: w } }), null);
  for (const w of [-1, 0.25, 6]) assert.notEqual(check(s, { t: 'settings', settings: { ...s.settings, weighTolerance: w } }), null);
});

test('a record from before reception existed still replays', () => {
  const s = initialState();
  const old = { ...s.settings } as Record<string, unknown>;
  delete old.weighIn;
  delete old.weighTolerance;
  const a = { t: 'settings', settings: old } as Action;
  assert.equal(check(s, a), null);
  assert.equal(apply(s, a).settings.weighIn, false);
});
