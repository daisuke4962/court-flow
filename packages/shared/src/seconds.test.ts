import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankAthlete, type Entry } from './entries.ts';
import { blankCategory } from './categories.ts';
import { checkSettings, DEFAULT_SETTINGS } from './settings.ts';
import { anneal, buildModel, decode, quickPlan, score, type Schedule } from './schedule.ts';
import { SECOND_GAP, secondClubs, secondsClash } from './seconds.ts';
import { apply, check, initialState, type Action, type State } from './state.ts';

const run = (s: State, ...as: Action[]) => as.reduce((x, a) => {
  const why = check(x, a);
  assert.equal(why, null, `${a.t}: ${JSON.stringify(why)}`);
  return apply(x, a);
}, s);
const single = (id: string, ev: 'K' | 'P', who: string): Entry => ({ id, event: ev, type: 'single', athleteIds: [who], label: '', categoryHint: '', withdrawn: false });
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

/** Club A has two in kyorugi k1, one in k2 and one in poomsae p1; B, C and D the rest. */
function sample(seconds = true, of: Record<string, number> = {}) {
  const clubs = ['A', 'B', 'A', 'C', 'A', 'D', 'A', 'B', 'C'];
  return run(initialState(),
    { t: 'settings', settings: { ...DEFAULT_SETTINGS, seconds, secondsOf: of } },
    { t: 'import', source: 'x', athletes: clubs.map((club, i) => ({ ...blankAthlete(`a${i}`), name: `N${i}`, club })),
      entries: clubs.map((_, i) => single(`e${i}`, i >= 6 ? 'P' : 'K', `a${i}`)) },
    { t: 'categoriesAdded', categories: [{ ...blankCategory('k1'), name: 'K1' }, { ...blankCategory('k2'), name: 'K2' }, { ...blankCategory('p1', 'P'), name: 'P1', format: 'score' }] },
    { t: 'assign', changes: [['e0', 'k1'], ['e1', 'k1'], ['e2', 'k1'], ['e3', 'k1'], ['e4', 'k2'], ['e5', 'k2'], ['e6', 'p1'], ['e7', 'p1'], ['e8', 'p1']] },
  );
}
const drawn = (s: State) => run(s,
  { t: 'draw', categoryId: 'k1', draw: { format: 'bracket', slots: ['e0', 'e1', 'e2', 'e3'], locked: false } },
  { t: 'draw', categoryId: 'p1', draw: { format: 'score', slots: ['e7', 'e6', 'e8'], locked: false } });

test('seconds are off unless set, and the numbers per club are checked', () => {
  assert.equal(buildModel(sample(false), 'd1').seconds, null);
  const bad = (of: unknown) => checkSettings({ ...DEFAULT_SETTINGS, seconds: true, secondsOf: of as Record<string, number> }).map(p => p.field);
  assert.deepEqual(bad({ A: 2 }), []);
  assert.deepEqual(bad({ A: 0 }), ['secondsOf']);
  assert.deepEqual(bad({ A: 11 }), ['secondsOf']);
  assert.deepEqual(bad({ A: 1.5 }), ['secondsOf']);
  assert.deepEqual(bad([]), ['secondsOf']);
  assert.deepEqual(secondClubs(sample()), ['A', 'B', 'C', 'D']);
});

test('who may be in each bout: sure in round one, by the chance of winning after it', () => {
  const M = buildModel(drawn(sample()), 'd1');
  const S = M.seconds!;
  const at = (task: number) => Object.fromEntries(S.at[task].map(x => [S.clubs[x.club], x.w]));
  const k1 = M.divTasks[M.index.get('k1')!].map(i => M.tasks[i]);
  // A v B and A v C, then the final: A unless both lose (3/4), B or C half the time each.
  assert.deepEqual(at(k1[0].id), { A: 1, B: 1 });
  assert.deepEqual(at(k1[1].id), { A: 1, C: 1 });
  const fin = at(k1[2].id);
  near(fin.A, 0.75); near(fin.B, 0.5); near(fin.C, 0.5);
  // Poomsae: each in their turn of the draw's order.
  const p1 = M.divTasks[M.index.get('p1')!][0];
  assert.deepEqual(S.at[p1].map(x => [S.clubs[x.club], x.w, x.a, x.b]), [['B', 1, 0, 1 / 3], ['A', 1, 1 / 3, 2 / 3], ['C', 1, 2 / 3, 1]]);
  // Before the draw: anyone could meet anyone.
  const U = buildModel(sample(), 'd1');
  const u = Object.fromEntries(U.seconds!.at[U.divTasks[U.index.get('k1')!][0]].map(x => [U.seconds!.clubs[x.club], x.w]));
  near(u.A, 0.75);
  near(U.seconds!.at[U.divTasks[U.index.get('p1')!][0]].find(x => U.seconds!.clubs[x.club] === 'A')!.w, 1 / 3);
});

test('a clash costs the time a club is short of seconds, times how likely it is', () => {
  const M = buildModel(drawn(sample()), 'd1');
  const [b1, b2] = M.divTasks[M.index.get('k1')!];
  const T = M.tasks.length;
  const sch = (pairs: [number, number, number][]): Schedule => {
    const start = new Array(T).fill(-1), end = new Array(T).fill(-1), court = new Array(T).fill(-1);
    for (const [t, c, s0] of pairs) { start[t] = s0; end[t] = s0 + 600; court[t] = c; }
    return { start, end, court, courtOf: [], divStart: [], divEnd: [], courtEnd: [], end_: 0, stuck: [] };
  };
  // Both of A's round-one bouts at once on two courts: sure, the whole bout and the walk over.
  const r = secondsClash(M, sch([[b1, 0, 36000], [b2, 1, 36000]]), true);
  near(r.cost, 600 + SECOND_GAP);
  assert.deepEqual(r.clashes.map(x => [x.club, x.from, x.to, x.courts, x.p]), [['A', 36000, 36600 + SECOND_GAP, [0, 1], 1]]);
  // On one court, one after the other: no clash. Far enough apart on two courts: none either.
  assert.equal(secondsClash(M, sch([[b1, 0, 36000], [b2, 0, 36600]])).cost, 0);
  assert.equal(secondsClash(M, sch([[b1, 0, 36000], [b2, 1, 36600 + SECOND_GAP]])).cost, 0);
  // Two seconds for A: no clash.
  const M2 = buildModel(drawn(sample(true, { A: 2 })), 'd1');
  assert.equal(secondsClash(M2, sch([[b1, 0, 36000], [b2, 1, 36000]])).cost, 0);
  // The final (A 3/4, B and C 1/2) against the poomsae group on another court, where B performs
  // 35800..36400, A 36400..37000 and C after: A is short 3/4 of the time, B half.
  const fin = M.divTasks[M.index.get('k1')!][2], p1 = M.divTasks[M.index.get('p1')!][0];
  const q = sch([[fin, 0, 36000], [p1, 1, 35800]]);
  q.end[p1] = 35800 + 1800;
  const c = secondsClash(M, q, true);
  const finEnd = 36600 + SECOND_GAP;
  near(c.cost, 0.75 * 0.75 * (finEnd - 36400) + 0.5 * 0.5 * (36400 + SECOND_GAP - 36000));
  assert.deepEqual(c.clashes.map(x => [x.club, x.courts, x.p]), [['A', [0, 1], 0.75], ['B', [0, 1], 0.5]]);
});

test('with seconds, the planner still keeps every bout and does no worse on its own score', () => {
  const s = drawn(sample());
  const M = buildModel(s, 'd1');
  const q = quickPlan(M);
  let x = 7;
  const res = anneal(M, q, 300, () => ((x = (x * 16807) % 2147483647) / 2147483647));
  assert.ok(res.score <= score(M, decode(M, q)) + 1e-9);
  assert.ok(res.schedule.start.every(v => v >= 0));
});
