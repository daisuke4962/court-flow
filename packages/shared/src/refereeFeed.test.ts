import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildModel, quickPlan, toIds } from './schedule.ts';
import { apply, check, initialState, type State } from './state.ts';
import { blankAthlete, checkAthlete } from './entries.ts';
import { blankCategory } from './categories.ts';
import { defaultDay } from './settings.ts';
import { categoryBouts } from './results.ts';
import { feedDay, refereeFeed, roundName } from './refereeFeed.ts';
import { guessMapping, readRows } from './import.ts';
import { readNat } from './nations.ts';
import { publicState } from './public.ts';

const ok = (s: State, a: Parameters<typeof apply>[1]) => { const r = check(s, a); assert.equal(r, null, JSON.stringify(r)); return apply(s, a); };

/** One court: a bracket of four (kyorugi) and a poomsae group of three. */
function day(): State {
  let s = initialState();
  s = ok(s, { t: 'days', days: [{ ...defaultDay(), id: 'd1', courts: 1, start: '09:00', date: '2027-03-06' }] });
  s = ok(s, { t: 'categoriesAdded', categories: [
    { ...blankCategory('k'), name: '男子 -54kg', format: 'bracket' },
    { ...blankCategory('p', 'P'), name: '女子 個人', format: 'score' },
  ] });
  const nats = ['JPN', 'KOR', 'CHN', '', 'JPN', 'BRA', 'FRA'];
  const athletes = nats.map((nat, i) => ({ ...blankAthlete(`a${i}`), name: `A${i}`, club: `c${i % 2}`, ...(nat ? { nat } : {}), region: i === 0 ? '東京都' : '' }));
  const entries = nats.map((_, i) => ({ id: `e${i}`, event: (i < 4 ? 'K' : 'P') as 'K' | 'P', type: 'single' as const, athleteIds: [`a${i}`], label: '', categoryHint: '', withdrawn: false }));
  s = ok(s, { t: 'import', source: 't', athletes, entries });
  s = ok(s, { t: 'assign', changes: [['e0', 'k'], ['e1', 'k'], ['e2', 'k'], ['e3', 'k'], ['e4', 'p'], ['e5', 'p'], ['e6', 'p']] });
  s = ok(s, { t: 'draw', categoryId: 'k', draw: { format: 'bracket', slots: ['e0', 'e1', 'e2', 'e3'], locked: true } });
  s = ok(s, { t: 'draw', categoryId: 'p', draw: { format: 'score', slots: ['e4', 'e5', 'e6'], locked: true } });
  const M = buildModel(s, 'd1');
  return ok(s, { t: 'plan', dayId: 'd1', plan: { courts: toIds(M, quickPlan(M)), how: 'auto' } });
}

test('athletes may carry a nationality and a region; older ones have neither', () => {
  assert.deepEqual(checkAthlete({ ...blankAthlete('a'), name: 'x' }), []);
  assert.deepEqual(checkAthlete({ ...blankAthlete('a'), name: 'x', nat: 'JPN', region: '大阪府' }), []);
  assert.deepEqual(checkAthlete({ ...blankAthlete('a'), name: 'x', nat: '' }), []);
  assert.deepEqual(checkAthlete({ ...blankAthlete('a'), name: 'x', nat: 'jpn' }), ['nat']);
  assert.equal(readNat('日本'), 'JPN');
  assert.equal(readNat('Korea'), 'KOR');
  assert.equal(readNat('?!'), null);
});

test('an entry sheet with nationality and region columns fills them in', () => {
  const rows = [['氏名', '国籍', '都道府県'], ['山田', '日本', '東京都'], ['Kim', 'どこか', ''], ['佐藤', '', '']];
  const m = guessMapping(rows[0]);
  assert.deepEqual(Object.values(m), ['name', 'nat', 'region']);
  const parsed = readRows(rows, 0, m, (() => { let n = 0; return () => `x${n++}`; })());
  assert.equal(parsed[0].athlete.nat, 'JPN');
  assert.equal(parsed[0].athlete.region, '東京都');
  assert.deepEqual(parsed[1].problems, ['nat']);
  assert.equal(parsed[2].athlete.nat, '');
  // A sheet without the columns leaves the fields off.
  const plain = readRows([['氏名'], ['山田']], 0, guessMapping(['氏名']), () => 'y');
  assert.equal('nat' in plain[0].athlete, false);
});

test('the feed lists the bouts to come in order, with who may still come into each side', () => {
  let s = day();
  assert.equal(feedDay(s, '2027-03-06')?.id, 'd1');
  const f = refereeFeed(s, '2027-03-06', 9 * 3600, 20);
  assert.equal(f.courts, 1);
  assert.equal(f.day?.n, 1);
  const k = f.items.filter(i => i.event === 'K');
  assert.deepEqual(k.map(i => i.round), ['SF', 'SF', 'F']);
  assert.deepEqual(k[0].sides.map(x => x.entry), ['e0', 'e1']);
  const final = k[2];
  assert.deepEqual(final.sides.map(x => x.entry), [null, null]);
  assert.deepEqual(final.sides.map(x => x.possible.sort()), [['e0', 'e1'], ['e2', 'e3']]);
  const p = f.items.find(i => i.event === 'P')!;
  assert.equal(p.round, 'P');
  assert.deepEqual(p.performers, ['e4', 'e5', 'e6']);
  assert.deepEqual(f.competitors.e0, { name: 'A0', nats: ['JPN'], clubs: ['c0'], regions: ['東京都'] });
  assert.deepEqual(f.competitors.e3.nats, []);
  // Labels are court-number like the printed timetable, starting at 1.
  assert.match(f.items[0].label, /^1-\d+$/);

  // The first semifinal is fought: it leaves the feed, and its winner is known in the final.
  const sf = categoryBouts(s, 'k')!.bouts.find(b => b.sides.includes('e0'))!;
  s = ok(s, { t: 'result', categoryId: 'k', bout: sf.key, result: { winner: 'e1', method: 'pts', at: 9 * 3600 + 600 } });
  const g = refereeFeed(s, '2027-03-06', 9 * 3600 + 600, 20);
  const final2 = g.items.find(i => i.round === 'F')!;
  assert.deepEqual(final2.sides[0], { entry: 'e1', possible: ['e1'] });
  assert.equal(g.items.filter(i => i.event === 'K').length, 2);
  // Ended bouts are listed, so Referee Flow knows rather than guesses.
  assert.deepEqual(f.ended, []);
  assert.deepEqual(g.ended, [`k|${sf.key}`]);
  // Fewer per court when asked.
  assert.equal(refereeFeed(s, '2027-03-06', 9 * 3600, 1).items.length, 1);
});

test('round names', () => {
  assert.equal(roundName({ kind: 'bout', round: 1, rounds: 4, match: 1 }), 'R16');
  assert.equal(roundName({ kind: 'bout', round: 2, rounds: 4, match: 1 }), 'QF');
  assert.equal(roundName({ kind: 'third' }), '3rd');
  assert.equal(roundName({ kind: 'rr', round: 2, a: 0, b: 1 }), 'RR2');
});

test('view-only pages get the nationality, not the region', () => {
  const s = publicState(day(), true);
  assert.equal(s.athletes[0].nat, 'JPN');
  assert.equal(s.athletes[0].region, undefined);
  assert.equal('nat' in s.athletes[3], false);
});
