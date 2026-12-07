import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankAthlete, type Entry } from './entries.ts';
import { blankCategory } from './categories.ts';
import { publicState } from './public.ts';
import { receptionRows } from './reception.ts';
import { balanceDesks, categoryStarts, deskItems, deskShares, desksOfRows, homeCategory, type DeskPlan } from './desks.ts';
import { apply, check, initialState, type Action, type State } from './state.ts';

const run = (s: State, ...as: Action[]) => as.reduce((x, a) => {
  const why = check(x, a);
  assert.equal(why, null, `${a.t}: ${JSON.stringify(why)}`);
  return apply(x, a);
}, s);

const single = (id: string, ev: 'K' | 'P', who: string): Entry => ({ id, event: ev, type: 'single', athleteIds: [who], label: '', categoryHint: '', withdrawn: false });

function sample() {
  return run(initialState(),
    { t: 'import', source: 'x', athletes: [
      { ...blankAthlete('a1'), name: '青木', kana: 'あおき', club: 'B道場' },
      { ...blankAthlete('a2'), name: '石田', kana: 'いしだ', club: 'A道場' },
      { ...blankAthlete('a3'), name: '上田', kana: 'うえだ', club: 'A道場' },
      { ...blankAthlete('a4'), name: '江藤', kana: 'えとう', club: 'C道場' },
    ], entries: [single('e1', 'K', 'a1'), single('e2', 'P', 'a1'), single('e3', 'K', 'a2'), single('e4', 'P', 'a3'), single('e5', 'P', 'a4')] },
    { t: 'categoriesAdded', categories: [{ ...blankCategory('k37', 'K'), name: '-37kg' }, { ...blankCategory('p1', 'P'), name: 'P' }] },
    { t: 'assign', changes: [['e1', 'k37'], ['e2', 'p1'], ['e3', 'k37'], ['e4', 'p1'], ['e5', 'p1']] },
  );
}

test('a desk plan is checked, saved per day, taken away with null or with its day', () => {
  let s = sample();
  const plan: DeskPlan = { by: 'category', count: 2, of: { k37: 1, p1: 2 } };
  const bad = (p: unknown, why: string) => assert.deepEqual(check(s, { t: 'desks', dayId: 'd1', plan: p as DeskPlan }), { code: 'invalid', detail: [why] });
  bad({ ...plan, count: 1 }, 'count');
  bad({ ...plan, count: 11 }, 'count');
  bad({ ...plan, by: 'age' }, 'format');
  bad({ ...plan, of: { k37: 3 } }, 'desk');
  bad({ ...plan, of: { k37: 1.5 } }, 'desk');
  assert.deepEqual(check(s, { t: 'desks', dayId: 'nope', plan }), { code: 'notFound' });
  s = run(s, { t: 'desks', dayId: 'd1', plan });
  assert.deepEqual(s.desks.d1, plan);
  assert.deepEqual(publicState(s, false).desks, s.desks);
  s = run(s, { t: 'desks', dayId: 'd1', plan: null });
  assert.deepEqual(s.desks, {});
  s = run(s, { t: 'days', days: [s.days[0], { ...s.days[0], id: 'd2' }] }, { t: 'desks', dayId: 'd2', plan });
  s = run(s, { t: 'days', days: [s.days[0]] });
  assert.deepEqual(s.desks, {});
});

test('by category, someone in two goes to the desk of the first to start', () => {
  let s = sample();
  // No plan yet: list order, so the kyorugi category counts as first.
  assert.equal(homeCategory(s.categories, categoryStarts(s, 'd1'))!.id, 'k37');
  const starts = new Map([['k37', 40000], ['p1', 33000]]);
  assert.equal(homeCategory(s.categories, starts)!.id, 'p1');

  s = run(s, { t: 'desks', dayId: 'd1', plan: { by: 'category', count: 2, of: { k37: 1, p1: 2 } } });
  const rows = receptionRows(s, 'd1');
  const desks = desksOfRows(s, 'd1', rows);
  assert.deepEqual(Object.fromEntries(desks), { a1: 1, a2: 1, a3: 2, a4: 2 });
  // Items count each competitor once, at their home category.
  assert.deepEqual(deskItems(s, 'd1', 'category', rows).map(x => [x.key, x.n]), [['k37', 2], ['p1', 2]]);
  s = run(s, { t: 'checkin', dayId: 'd1', athleteId: 'a3', here: true, at: 30000 });
  const shares = deskShares(s.desks.d1, deskItems(s, 'd1', 'category', rows), receptionRows(s, 'd1'), desks);
  assert.deepEqual(shares.map(x => [x.desk, x.items.map(i => i.key), x.here, x.total]), [[1, ['k37'], 0, 2], [2, ['p1'], 1, 2]]);
});

test('by club, and anything not shared out goes to desk 1', () => {
  let s = sample();
  s = run(s, { t: 'desks', dayId: 'd1', plan: { by: 'club', count: 3, of: { 'B道場': 2, 'C道場': 3 } } });
  const rows = receptionRows(s, 'd1');
  assert.deepEqual(Object.fromEntries(desksOfRows(s, 'd1', rows)), { a1: 2, a2: 1, a3: 1, a4: 3 });
  assert.deepEqual(deskItems(s, 'd1', 'club', rows).map(x => [x.key, x.n]), [['A道場', 2], ['B道場', 1], ['C道場', 1]]);
});

test('sharing out keeps neighbours together and the busiest desk as light as it can be', () => {
  const items = [5, 1, 1, 6, 2, 3, 4].map((n, i) => ({ key: `c${i}`, label: '', n }));
  const of = balanceDesks(items, 3);
  const load = [0, 0, 0];
  items.forEach(x => { load[of[x.key] - 1] += x.n; });
  // 5+1+1 | 6+2 | 3+4: no split into runs does better than 8.
  assert.equal(Math.max(...load), 8);
  // Each desk takes a run of neighbours, in order.
  const seq = items.map(x => of[x.key]);
  assert.deepEqual(seq, [...seq].sort((a, b) => a - b));
  // More desks than items: one each, the rest empty.
  assert.deepEqual(balanceDesks(items.slice(0, 2), 4), { c0: 1, c1: 2 });
  // Nobody to share: still every item gets a desk.
  assert.deepEqual(Object.keys(balanceDesks([{ key: 'x', label: '', n: 0 }, { key: 'y', label: '', n: 0 }], 2)).sort(), ['x', 'y']);
});
