import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bracketSize, clubClashes, clubPenalty, drawBracket, drawOrder, meetRound, roundRobinRounds, seedOrder, unplaced,
} from './draw.ts';
import { blankAthlete } from './entries.ts';
import { blankCategory } from './categories.ts';
import { apply, check, initialState } from './state.ts';

const lcg = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

test('bracket sizes, seeding order and meeting rounds', () => {
  assert.deepEqual([1, 2, 3, 5, 8, 9].map(bracketSize), [2, 2, 4, 8, 8, 16]);
  assert.deepEqual(seedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
  assert.equal(meetRound(0, 1), 1);
  assert.equal(meetRound(0, 3), 2);
  assert.equal(meetRound(0, 7), 3);
  assert.equal(meetRound(5, 6), 2);
});

test('byes go to the top ranks, seeds to their places, and no bye meets a bye', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
  const slots = drawBracket(ids, ['c', 'a'], new Map(), lcg(3));
  assert.equal(slots.length, 8);
  assert.equal(slots[0], 'c');        // seed 1 at the top
  assert.equal(slots[4], 'a');        // seed 2 in the other half (rank order 1,8,4,5,2,7,3,6)
  assert.equal(slots[1], null);       // the two byes face seeds 1 and 2
  assert.equal(slots[5], null);
  assert.deepEqual([...slots].filter(Boolean).sort(), ids);
  for (let i = 0; i < 8; i += 2) assert.ok(slots[i] || slots[i + 1]);
});

test('teammates are kept apart when the bracket allows it', () => {
  // 16 entries, 4 clubs of 4: a perfect draw puts each club in a different quarter.
  const ids = Array.from({ length: 16 }, (_, i) => `e${i}`);
  const clubs = new Map(ids.map((id, i) => [id, [`club${i % 4}`]]));
  for (const seed of [1, 2, 3, 4, 5]) {
    const slots = drawBracket(ids, [], clubs, lcg(seed));
    assert.equal(clubClashes(slots, clubs).length, 0);
    // No teammates in the same quarter: they meet in the semi-final at the earliest.
    for (let i = 0; i < 16; i++) for (let j = i + 1; j < 16; j++) {
      if (clubs.get(slots[i]!)![0] === clubs.get(slots[j]!)![0]) assert.ok(meetRound(i, j) >= 3);
    }
  }
  // One big club of 6 in 8: some first-round clashes are unavoidable, but no more than needed (2).
  const big = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const bc = new Map(big.map((id, i) => [id, [i < 6 ? 'big' : `x${i}`]]));
  const s2 = drawBracket(big, [], bc, lcg(9));
  assert.equal(clubClashes(s2, bc).length / 2, 2);
  assert.ok(clubPenalty(s2, bc) > 0);
});

test('a large bracket draws quickly', () => {
  const ids = Array.from({ length: 120 }, (_, i) => `e${i}`);
  const clubs = new Map(ids.map((id, i) => [id, [`club${i % 9}`]]));
  const t0 = Date.now();
  const slots = drawBracket(ids, ids.slice(0, 8), clubs, lcg(7));
  assert.ok(Date.now() - t0 < 3000);
  assert.equal(slots.length, 128);
  assert.equal(clubClashes(slots, clubs).length, 0);
});

test('orders and round robins', () => {
  const o = drawOrder(['a', 'b', 'c', 'd'], ['d'], lcg(1));
  assert.equal(o[0], 'd');
  assert.deepEqual([...o].sort(), ['a', 'b', 'c', 'd']);
  // Every pair meets once.
  for (const n of [2, 3, 4, 5]) {
    const pairs = roundRobinRounds(n).flat().map(p => p.join('-'));
    assert.equal(pairs.length, (n * (n - 1)) / 2);
    assert.equal(new Set(pairs).size, pairs.length);
  }
  assert.equal(roundRobinRounds(5).length, 5);
});

test('draw actions: members only, kept true when entries move, locked draws stay', () => {
  let s = initialState();
  const cat = { ...blankCategory('k'), name: 'K' }, other = { ...blankCategory('k2'), name: 'K2' };
  s = apply(s, { t: 'categoriesAdded', categories: [cat, other] });
  for (const id of ['a', 'b', 'c']) {
    s = apply(s, { t: 'athlete', athlete: { ...blankAthlete(id), name: id } });
    s = apply(s, { t: 'entry', entry: { id: `e${id}`, event: 'K', type: 'single', athleteIds: [id], label: '', categoryHint: '', withdrawn: false } });
  }
  s = apply(s, { t: 'assign', changes: [['ea', 'k'], ['eb', 'k'], ['ec', 'k']] });
  const draw = { format: 'bracket' as const, slots: ['ea', null, 'eb', 'ec'], locked: false };
  assert.equal(check(s, { t: 'draw', categoryId: 'k', draw: { ...draw, slots: ['ea', 'ea', 'eb', 'ec'] } })?.code, 'invalid');
  assert.equal(check(s, { t: 'draw', categoryId: 'k', draw: { ...draw, slots: ['ea', 'eb', 'ec'] } })?.code, 'invalid');
  assert.equal(check(s, { t: 'draw', categoryId: 'k', draw: { ...draw, format: 'roundRobin' } })?.code, 'invalid');
  s = apply(s, { t: 'draw', categoryId: 'k', draw });
  s = apply(s, { t: 'seeds', categoryId: 'k', entryIds: ['eb'] });
  s = apply(s, { t: 'drawLocked', categoryId: 'k', locked: true });
  assert.equal(check(s, { t: 'drawRemoved', categoryId: 'k' })?.code, 'invalid');
  // An entry moved to another category leaves an empty place (a bye) and its seed.
  s = apply(s, { t: 'assign', changes: [['eb', 'k2']] });
  assert.deepEqual(s.draws.k.slots, ['ea', null, null, 'ec']);
  assert.equal(s.draws.k.locked, true);
  assert.equal(s.seeds.k, undefined);
  assert.deepEqual(unplaced(s.draws.k, ['ea', 'ec', 'ex']), ['ex']);
  // A change of format ends the draw.
  s = apply(s, { t: 'category', category: { ...cat, format: 'roundRobin' } });
  assert.equal(s.draws.k, undefined);
});
