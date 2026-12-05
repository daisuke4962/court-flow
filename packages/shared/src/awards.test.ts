import { test } from 'node:test';
import assert from 'node:assert/strict';
import { awaitingAward, categoryMedals, medalCount } from './awards.ts';
import { blankAthlete } from './entries.ts';
import { blankCategory, type Category } from './categories.ts';
import { drawBracket } from './draw.ts';
import { categoryBouts, type BoutResult } from './results.ts';
import { apply, check, initialState, type Action, type State } from './state.ts';

const lcg = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const ok = (s: State, a: Action) => { const r = check(s, a); assert.equal(r, null, JSON.stringify(r)); return apply(s, a); };
const res = (winner: string, at: number): BoutResult => ({ winner, method: 'pts', at });

/** Categories with `n` single entries each (or pairs), drawn and confirmed. */
function make(spec: { id: string; n: number; format: Category['format']; pair?: boolean }[], third = false): State {
  let s = initialState();
  s = ok(s, { t: 'settings', settings: { ...s.settings, thirdPlace: third } });
  for (const c of spec) {
    const event = c.format === 'score' || c.pair ? 'P' : 'K';
    const type = c.pair ? 'pair' as const : 'single' as const;
    s = ok(s, { t: 'categoriesAdded', categories: [{ ...blankCategory(c.id, event), name: c.id, format: c.format, type }] });
    const per = c.pair ? 2 : 1;
    const athletes = Array.from({ length: c.n * per }, (_, i) => ({ ...blankAthlete(`${c.id}a${i}`), name: `${c.id}A${i}`, club: `k${i % 3}` }));
    const entries = Array.from({ length: c.n }, (_, i) => ({
      id: `${c.id}e${i}`, event, type, athleteIds: athletes.slice(i * per, i * per + per).map(a => a.id), label: c.pair ? `P${i}` : '', categoryHint: '', withdrawn: false,
    }));
    s = ok(s, { t: 'import', source: 't', athletes, entries });
    s = ok(s, { t: 'assign', changes: entries.map(e => [e.id, c.id] as [string, string]) });
    const ids = entries.map(e => e.id);
    s = ok(s, { t: 'draw', categoryId: c.id, draw: { format: c.format, slots: c.format === 'bracket' ? drawBracket(ids, [], new Map(), lcg(c.n + 1)) : ids, locked: true } });
  }
  return s;
}

function playAll(s: State, catId: string, at: number): State {
  for (;;) {
    const b = categoryBouts(s, catId)!.bouts.find(x => !x.result && x.sides.every(y => y !== null));
    if (!b) return s;
    s = ok(s, { t: 'result', categoryId: catId, bout: b.key, result: res(b.sides[0]!, at++) });
  }
}

test('medals expected before a category is over, by its size and format', () => {
  const s = make([{ id: 'b1', n: 1, format: 'bracket' }, { id: 'b2', n: 2, format: 'bracket' }, { id: 'b3', n: 3, format: 'bracket' },
    { id: 'b6', n: 6, format: 'bracket' }, { id: 'rr', n: 4, format: 'roundRobin' }, { id: 'sc', n: 5, format: 'score' }, { id: 'pp', n: 4, format: 'bracket', pair: true }]);
  const m = (id: string) => categoryMedals(s, s.categories.find(c => c.id === id)!);
  assert.deepEqual(m('b1'), { gold: 1, silver: 0, bronze: 0 });
  assert.deepEqual(m('b2'), { gold: 1, silver: 1, bronze: 0 });
  assert.deepEqual(m('b3'), { gold: 1, silver: 1, bronze: 1 });
  assert.deepEqual(m('b6'), { gold: 1, silver: 1, bronze: 2 });
  assert.deepEqual(m('rr'), { gold: 1, silver: 1, bronze: 1 });
  assert.deepEqual(m('sc'), { gold: 1, silver: 1, bronze: 1 });
  // A pair's members each get one.
  assert.deepEqual(m('pp'), { gold: 2, silver: 2, bronze: 4 });
  const t = make([{ id: 'b6', n: 6, format: 'bracket' }], true);
  assert.deepEqual(categoryMedals(t, t.categories[0]), { gold: 1, silver: 1, bronze: 1 });
});

test('a finished category waits for its award, first finished first; marking moves its medals to given', () => {
  let s = make([{ id: 'x', n: 4, format: 'bracket' }, { id: 'y', n: 3, format: 'bracket' }]);
  assert.notEqual(check(s, { t: 'awarded', categoryId: 'x', done: true, at: 1 }), null);
  s = playAll(s, 'y', 36000);
  s = playAll(s, 'x', 37000);
  assert.deepEqual(awaitingAward(s, s.categories).map(c => c.id), ['y', 'x']);
  s = ok(s, { t: 'awarded', categoryId: 'y', done: true, at: 38000 });
  assert.deepEqual(awaitingAward(s, s.categories).map(c => c.id), ['x']);
  const m = medalCount(s, s.categories);
  assert.deepEqual(m.given, { gold: 1, silver: 1, bronze: 1 });
  assert.deepEqual(m.toCome, { gold: 1, silver: 1, bronze: 2 });
  assert.deepEqual(m.all, { gold: 2, silver: 2, bronze: 3 });
  s = ok(s, { t: 'awarded', categoryId: 'y', done: false, at: 38100 });
  assert.equal(s.awarded.y, undefined);
  assert.notEqual(check(s, { t: 'awarded', categoryId: 'y', done: false, at: 1 }), null);
  // A category that goes takes its mark along.
  s = ok(s, { t: 'awarded', categoryId: 'x', done: true, at: 38200 });
  s = apply(s, { t: 'categoryRemoved', id: 'x' });
  assert.deepEqual(s.awarded, {});
});
