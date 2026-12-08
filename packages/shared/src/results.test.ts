import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categoryBouts, categoryDone, placings, type BoutResult } from './results.ts';
import { apply, check, initialState, type Action, type State } from './state.ts';
import { blankAthlete } from './entries.ts';
import { blankCategory, type Category } from './categories.ts';
import { drawBracket } from './draw.ts';

const lcg = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** One category of `n` entries with a confirmed draw. */
function cat(n: number, format: Category['format'], opts: { third?: boolean; event?: 'K' | 'P' } = {}): { s: State; ids: string[] } {
  const event = opts.event ?? (format === 'score' ? 'P' : 'K');
  let s = initialState();
  s = apply(s, { t: 'settings', settings: { ...s.settings, thirdPlace: !!opts.third } });
  s = apply(s, { t: 'categoriesAdded', categories: [{ ...blankCategory('c', event), name: 'C', format }] });
  const athletes = Array.from({ length: n }, (_, i) => ({ ...blankAthlete(`a${i}`), name: `A${i}`, club: `club${i % 4}` }));
  const entries = athletes.map(a => ({ id: `e${a.id}`, event, type: 'single' as const, athleteIds: [a.id], label: '', categoryHint: '', withdrawn: false }));
  s = apply(s, { t: 'import', source: 't', athletes, entries });
  s = apply(s, { t: 'assign', changes: entries.map(e => [e.id, 'c'] as [string, string]) });
  const ids = entries.map(e => e.id);
  const slots = format === 'bracket' ? drawBracket(ids, [], new Map(), lcg(n + 3)) : ids;
  s = apply(s, { t: 'draw', categoryId: 'c', draw: { format, slots, locked: true } });
  return { s, ids };
}

const ok = (s: State, a: Action) => { const r = check(s, a); assert.equal(r, null, JSON.stringify(r)); return apply(s, a); };
const res = (winner: string, at = 36000): BoutResult => ({ winner, method: 'pts', at });

/** Plays every bout the upper side wins, round by round, until none is left to play. */
function playAll(s: State, pick: (sides: string[]) => string = x => x[0]): State {
  for (;;) {
    const b = categoryBouts(s, 'c')!.bouts.find(x => !x.result && x.sides.every(y => y !== null));
    if (!b) return s;
    s = ok(s, { t: 'result', categoryId: 'c', bout: b.key, result: res(pick(b.sides as string[])) });
  }
}

test('a bracket advances with the results; sides unknown until the bouts before are in', () => {
  let { s } = cat(6, 'bracket');
  const bouts = categoryBouts(s, 'c')!.bouts;
  assert.equal(bouts.length, 5);
  const r1 = bouts.filter(b => b.label.kind === 'bout' && b.label.round === 1);
  const r2 = bouts.find(b => b.label.kind === 'bout' && b.label.round === 2 && b.sides.includes(null))!;
  // Not yet: one side of a round-two bout is not known.
  assert.ok(check(s, { t: 'result', categoryId: 'c', bout: r2.key, result: res(r2.sides.find(x => x)!) }));
  // Wrong winner.
  assert.ok(check(s, { t: 'result', categoryId: 'c', bout: r1[0].key, result: res('nobody') }));
  s = ok(s, { t: 'result', categoryId: 'c', bout: r1[0].key, result: res(r1[0].sides[1]!) });
  const after = categoryBouts(s, 'c')!.bouts;
  assert.ok(after.some(b => b.label.kind === 'bout' && b.label.round === 2 && b.sides.includes(r1[0].sides[1])));
  s = playAll(s);
  const p = placings(s, 'c');
  assert.deepEqual(p.map(x => x.place), [1, 2, 3, 3]);
});

test('corrections: the same winner any time, another winner or removal only before the next bout', () => {
  let { s } = cat(4, 'bracket');
  const [a, b] = categoryBouts(s, 'c')!.bouts.filter(x => x.label.kind === 'bout' && x.label.round === 1);
  s = ok(s, { t: 'result', categoryId: 'c', bout: a.key, result: res(a.sides[0]!) });
  s = ok(s, { t: 'result', categoryId: 'c', bout: a.key, result: res(a.sides[1]!) });   // changed before the next bout
  s = ok(s, { t: 'result', categoryId: 'c', bout: b.key, result: res(b.sides[0]!) });
  const final = categoryBouts(s, 'c')!.bouts.find(x => x.task.final)!;
  s = ok(s, { t: 'result', categoryId: 'c', bout: final.key, result: res(final.sides[0]!) });
  assert.deepEqual(check(s, { t: 'result', categoryId: 'c', bout: a.key, result: res(a.sides[0]!) }), { code: 'invalid', detail: ['laterBout'] });
  assert.ok(check(s, { t: 'resultRemoved', categoryId: 'c', bout: a.key }));
  s = ok(s, { t: 'result', categoryId: 'c', bout: a.key, result: { ...res(a.sides[1]!), method: 'rsc', score: 'RSC R2' } });
  s = ok(s, { t: 'resultRemoved', categoryId: 'c', bout: final.key });
  s = ok(s, { t: 'resultRemoved', categoryId: 'c', bout: a.key });
});

test('with results the draw stays: no redraw, unlock, format change, removal, withdrawal or move of who fought', () => {
  let { s, ids } = cat(4, 'bracket');
  const a = categoryBouts(s, 'c')!.bouts[0];
  s = ok(s, { t: 'result', categoryId: 'c', bout: a.key, result: res(a.sides[0]!) });
  assert.ok(check(s, { t: 'drawLocked', categoryId: 'c', locked: false }));
  assert.ok(check(s, { t: 'draw', categoryId: 'c', draw: s.draws.c }));
  assert.ok(check(s, { t: 'drawRemoved', categoryId: 'c' }));
  assert.ok(check(s, { t: 'categoryRemoved', id: 'c' }));
  assert.ok(check(s, { t: 'category', category: { ...s.categories[0], format: 'roundRobin' } }));
  assert.equal(check(s, { t: 'category', category: { ...s.categories[0], name: 'New name' } }), null);
  assert.ok(check(s, { t: 'withdrawn', entryId: a.sides[1]!, withdrawn: true }));
  assert.ok(check(s, { t: 'assign', changes: [[a.sides[0]!, null]] }));
  const fought = s.entries.find(e => e.id === a.sides[0])!;
  assert.ok(check(s, { t: 'entry', entry: { ...fought, withdrawn: true } }));
  assert.equal(check(s, { t: 'entry', entry: { ...fought, categoryHint: 'x' } }), null);
  assert.ok(check(s, { t: 'entryRemoved', id: fought.id }));
  assert.ok(check(s, { t: 'athleteRemoved', id: fought.athleteIds[0] }));
  // Someone who has not fought yet may still withdraw (a walkover).
  const other = ids.find(id => !a.sides.includes(id))!;
  assert.equal(check(s, { t: 'withdrawn', entryId: other, withdrawn: true }), null);
  // Without a confirmed draw, no results.
  const u = cat(4, 'bracket');
  const s2 = apply(u.s, { t: 'drawLocked', categoryId: 'c', locked: false });
  const b = categoryBouts(s2, 'c')!.bouts[0];
  assert.deepEqual(check(s2, { t: 'result', categoryId: 'c', bout: b.key, result: res(b.sides[0]!) }), { code: 'invalid', detail: ['notLocked'] });
});

test('third-place bout: places 1 to 4', () => {
  let { s } = cat(8, 'bracket', { third: true });
  assert.ok(categoryBouts(s, 'c')!.bouts.some(b => b.key === 'third'));
  s = playAll(s);
  assert.deepEqual(placings(s, 'c').map(x => x.place), [1, 2, 3, 4]);
  // Two entries: one bout, places 1 and 2.
  let two = cat(2, 'bracket').s;
  two = playAll(two);
  assert.deepEqual(placings(two, 'c').map(x => x.place), [1, 2]);
});

test('round robin: wins, then the bout between two level, three level stay level', () => {
  let { s, ids } = cat(3, 'roundRobin');
  assert.deepEqual(placings(s, 'c'), []);
  // e0 beats e1, e1 beats e2, e2 beats e0: all level.
  const beats: Record<string, string> = { [ids[0]]: ids[1], [ids[1]]: ids[2], [ids[2]]: ids[0] };
  s = playAll(s, ([x, y]) => (beats[x] === y ? x : y));
  assert.deepEqual(placings(s, 'c').map(p => p.place), [1, 1, 1]);
  // Four: e0 wins all; e1 and e2 level on wins, e1 beat e2.
  let f = cat(4, 'roundRobin');
  const order = f.ids;
  const rank = (x: string) => order.indexOf(x);
  f.s = playAll(f.s, ([x, y]) => {
    if (x === order[3] && y === order[2] || x === order[2] && y === order[3]) return order[3];   // e3 beats e2
    return rank(x) < rank(y) ? x : y;
  });
  // wins: e0 3, e1 2, e2 0, e3 1 -> e0, e1, e3, e2
  assert.deepEqual(placings(f.s, 'c').map(p => [p.entryId, p.place]), [[order[0], 1], [order[1], 2], [order[3], 3], [order[2], 4]]);
});

test('poomsae by score: scores checked, highest first, ties share a place', () => {
  let { s, ids } = cat(4, 'score');
  assert.ok(check(s, { t: 'score', categoryId: 'c', entryId: ids[0], score: 7.1234, at: 0 }));
  assert.ok(check(s, { t: 'score', categoryId: 'c', entryId: ids[0], score: 101, at: 0 }));
  assert.ok(check(s, { t: 'score', categoryId: 'c', entryId: 'nope', score: 7, at: 0 }));
  s = ok(s, { t: 'score', categoryId: 'c', entryId: ids[0], score: 7.85, at: 0 });
  s = ok(s, { t: 'score', categoryId: 'c', entryId: ids[1], score: 8.12, at: 0 });
  s = ok(s, { t: 'score', categoryId: 'c', entryId: ids[2], score: 7.85, at: 0 });
  assert.deepEqual(placings(s, 'c').map(p => [p.entryId, p.place]), [[ids[1], 1], [ids[0], 2], [ids[2], 2]]);
  assert.ok(check(s, { t: 'result', categoryId: 'c', bout: 'score', result: res(ids[0]) }));
  s = ok(s, { t: 'score', categoryId: 'c', entryId: ids[2], score: null, at: 0 });
  assert.equal(placings(s, 'c').length, 2);
  assert.ok(check(s, { t: 'drawLocked', categoryId: 'c', locked: false }));
});

test('poomsae by score: a tie place from Poomsae Scoring separates the same score', () => {
  let { s, ids } = cat(4, 'score');
  assert.ok(check(s, { t: 'score', categoryId: 'c', entryId: ids[0], score: 7.85, at: 0, tb: 0 }));
  assert.ok(check(s, { t: 'score', categoryId: 'c', entryId: ids[0], score: 7.85, at: 0, tb: 1.5 }));
  s = ok(s, { t: 'score', categoryId: 'c', entryId: ids[0], score: 7.85, at: 0, tb: 3 });
  s = ok(s, { t: 'score', categoryId: 'c', entryId: ids[1], score: 8.12, at: 0 });
  s = ok(s, { t: 'score', categoryId: 'c', entryId: ids[2], score: 7.85, at: 0, tb: 2 });
  s = ok(s, { t: 'score', categoryId: 'c', entryId: ids[3], score: 7.85, at: 0, tb: 2 });
  assert.deepEqual(placings(s, 'c').map(p => [p.entryId, p.place]), [[ids[1], 1], [ids[2], 2], [ids[3], 2], [ids[0], 4]]);
  // A score typed in by hand without a tie place stays level with every other of the same score.
  s = ok(s, { t: 'score', categoryId: 'c', entryId: ids[3], score: 7.85, at: 0 });
  assert.equal(s.scores.c[ids[3]].tb, undefined);
  assert.deepEqual(placings(s, 'c').map(p => [p.entryId, p.place]), [[ids[1], 1], [ids[3], 2], [ids[2], 2], [ids[0], 3]]);
});

test('a category is over once every bout has a result, or every performer a score', () => {
  let { s } = cat(5, 'bracket');
  assert.equal(categoryDone(s, 'c'), false);
  s = playAll(s);
  assert.equal(categoryDone(s, 'c'), true);
  let r = cat(4, 'roundRobin');
  r.s = playAll(r.s);
  assert.equal(categoryDone(r.s, 'c'), true);
  let p = cat(3, 'score');
  p.s = ok(p.s, { t: 'score', categoryId: 'c', entryId: p.ids[0], score: 7.1, at: 36000 });
  assert.equal(categoryDone(p.s, 'c'), false);
  // A withdrawn performer is not waited for.
  p.s = ok(p.s, { t: 'score', categoryId: 'c', entryId: p.ids[1], score: 7.3, at: 36000 });
  p.s = { ...p.s, entries: p.s.entries.map(e => (e.id === p.ids[2] ? { ...e, withdrawn: true } : e)) };
  assert.equal(categoryDone(p.s, 'c'), true);
  assert.equal(categoryDone(p.s, 'nothing'), false);
});
