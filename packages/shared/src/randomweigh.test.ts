import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawRandom, randomCategories, randomLimit, randomPool, randomStatus, ruleCount, type RandomDraw } from './randomweigh.ts';
import { publicState } from './public.ts';
import { apply, check, initialState, type Action, type State } from './state.ts';
import { blankAthlete } from './entries.ts';
import { blankCategory } from './categories.ts';

const ok = (s: State, a: Action) => { const r = check(s, a); assert.equal(r, null, JSON.stringify(r)); return apply(s, a); };
const no = (s: State, a: Action) => assert.notEqual(check(s, a), null);

/** A -54kg category with `n` entries e0.., an open +87kg, a team category and a poomsae one. */
function setup(n: number): State {
  let s = initialState();
  s = apply(s, { t: 'categoriesAdded', categories: [
    { ...blankCategory('k54', 'K'), name: '-54', weightOver: 48, weightUpTo: 54 },
    { ...blankCategory('k87', 'K'), name: '+87', weightOver: 87 },
    { ...blankCategory('kt', 'K'), name: 'team', type: 'team', weightUpTo: 300 },
    { ...blankCategory('p', 'P'), name: 'P' },
  ] });
  const athletes = Array.from({ length: n }, (_, i) => ({ ...blankAthlete(`a${i}`), name: `A${i}`, weight: 52 }));
  const entries = athletes.map(a => ({ id: `e${a.id.slice(1)}`, event: 'K' as const, type: 'single' as const, athleteIds: [a.id], label: '', categoryHint: '', withdrawn: false }));
  s = apply(s, { t: 'import', source: 't', athletes, entries });
  return apply(s, { t: 'assign', changes: entries.map((e): [string, string] => [e.id, 'k54']) });
}
const draw = (s: State, picked: string[], pool = randomPool(s, s.categories[0])): RandomDraw => ({ at: 25200, rule: ruleCount(pool.length), pool, picked });

test('Article 9.2.1: how many by the number of contestants', () => {
  const want: [number, number][] = [[0, 0], [3, 0], [4, 2], [8, 2], [9, 4], [16, 4], [17, 6], [32, 6], [33, 7], [35, 7], [36, 8], [40, 8], [64, 13], [100, 20]];
  for (const [n, k] of want) assert.equal(ruleCount(n), k, `${n} contestants`);
});

test('only individual kyorugi with an upper limit; the limit is 5% over, with the tolerance', () => {
  const s = setup(5);
  assert.deepEqual(randomCategories(s, s.days[0].id).map(c => c.id), ['k54']);
  assert.equal(randomLimit(s.categories[0], 0), 56.7);
  assert.equal(randomLimit(s.categories[0], 0.1), 56.8);
  assert.deepEqual(randomStatus(undefined, 56.7), { status: 'todo', off: 0 });
  assert.deepEqual(randomStatus({ at: 1, kg: 56.7 }, 56.7), { status: 'ok', off: 0 });
  assert.deepEqual(randomStatus({ at: 1, kg: 56.9 }, 56.7), { status: 'over', off: 0.2 });
  assert.deepEqual(randomStatus({ at: 1, kg: 40 }, 56.7), { status: 'ok', off: 0 }, 'underweight is not checked');
  assert.deepEqual(randomStatus({ at: 1, absent: true }, 56.7), { status: 'absent', off: 0 });
});

test('the pool leaves out the withdrawn and, with weigh-in, those outside the category', () => {
  let s = setup(5);
  s = apply(s, { t: 'withdrawn', entryId: 'e0', withdrawn: true });
  s = apply(s, { t: 'settings', settings: { ...s.settings, weighIn: true } });
  const d = s.days[0].id;
  s = apply(s, { t: 'checkin', dayId: d, athleteId: 'a1', here: true, at: 1, kg: 55 });
  s = apply(s, { t: 'checkin', dayId: d, athleteId: 'a2', here: true, at: 1, kg: 53 });
  assert.deepEqual(randomPool(s, s.categories[0]), ['e2', 'e3', 'e4']);
  s = apply(s, { t: 'checkin', dayId: d, athleteId: 'a1', here: true, at: 1, allow: true });
  assert.deepEqual(randomPool(s, s.categories[0]), ['e1', 'e2', 'e3', 'e4']);
});

test('drawing: from the pool, without repeats, and fair enough', () => {
  const pool = ['a', 'b', 'c', 'd', 'e'];
  const seen: Record<string, number> = {};
  let x = 1;
  const rnd = () => { x = (x * 48271) % 2147483647; return x / 2147483647; };
  for (let i = 0; i < 5000; i++) {
    const p = drawRandom(pool, 2, rnd);
    assert.equal(new Set(p).size, 2);
    for (const id of p) seen[id] = (seen[id] ?? 0) + 1;
  }
  for (const id of pool) assert.ok(seen[id] > 1800 && seen[id] < 2200, `${id}: ${seen[id]}`);
  assert.deepEqual(drawRandom(pool, 9, rnd).sort(), pool);
});

test('a draw is checked, weighed once, stands once weighed, and stays off the public pages', () => {
  let s = setup(9);
  no(s, { t: 'randomDraw', categoryId: 'k87', draw: { at: 1, rule: 0, pool: [], picked: [] } });
  no(s, { t: 'randomDraw', categoryId: 'k54', draw: draw(s, ['zz']) });
  no(s, { t: 'randomDraw', categoryId: 'k54', draw: draw(s, ['e1', 'e1']) });
  no(s, { t: 'randomDraw', categoryId: 'k54', draw: draw(s, []) });
  no(s, { t: 'randomWeight', entryId: 'e1', kg: 55, absent: false, at: 1 });
  // The TD may draw a number other than the rule's (4 for 9).
  s = ok(s, { t: 'randomDraw', categoryId: 'k54', draw: draw(s, ['e1', 'e5', 'e7']) });
  assert.equal(s.random.k54.rule, 4);
  // Drawn again before anyone is weighed.
  s = ok(s, { t: 'randomDraw', categoryId: 'k54', draw: draw(s, ['e2', 'e3', 'e4', 'e8']) });
  no(s, { t: 'randomWeight', entryId: 'e1', kg: 55, absent: false, at: 1 });
  no(s, { t: 'randomWeight', entryId: 'e2', kg: 5, absent: false, at: 1 });
  no(s, { t: 'randomWeight', entryId: 'e2', kg: 55, absent: true, at: 1 });
  s = ok(s, { t: 'randomWeight', entryId: 'e2', kg: 57.25, absent: false, at: 27000 });
  s = ok(s, { t: 'randomWeight', entryId: 'e3', kg: null, absent: true, at: 27000 });
  assert.deepEqual(s.randomKg, { e2: { at: 27000, kg: 57.25 }, e3: { at: 27000, absent: true } });
  // Once someone is weighed, the draw stands.
  no(s, { t: 'randomDraw', categoryId: 'k54', draw: draw(s, ['e1']) });
  no(s, { t: 'randomDraw', categoryId: 'k54', draw: null });
  // A mistake is corrected by clearing it.
  s = ok(s, { t: 'randomWeight', entryId: 'e3', kg: null, absent: false, at: 27100 });
  assert.equal(s.randomKg.e3, undefined);
  // Failing leaves the decision with HQ: nothing is withdrawn by itself.
  assert.equal(s.entries.find(e => e.id === 'e2')!.withdrawn, false);
  const pub = publicState(s, true);
  assert.deepEqual([pub.random, pub.randomKg], [{}, {}]);
  // A removed category takes its draw and weights.
  s = ok(s, { t: 'categoryRemoved', id: 'k54' });
  assert.deepEqual([s.random, s.randomKg], [{}, {}]);
});
