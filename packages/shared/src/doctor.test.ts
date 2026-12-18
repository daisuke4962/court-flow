import { test } from 'node:test';
import assert from 'node:assert/strict';
import { athleteBouts, stopMarked, stopPlan } from './doctor.ts';
import { blankDoctor, type Incident } from './incidents.ts';
import { categoryBouts, type BoutResult } from './results.ts';
import { publicState, staffState } from './public.ts';
import { apply, check, initialState, type Action, type State } from './state.ts';
import { blankAthlete } from './entries.ts';
import { blankCategory } from './categories.ts';

const ok = (s: State, a: Action) => { const r = check(s, a); assert.equal(r, null, JSON.stringify(r)); return apply(s, a); };
const res = (winner: string, method: BoutResult['method'] = 'pts'): BoutResult => ({ winner, method, at: 36000 });

/**
 * Four kyorugi entries a0..a3 in a bracket with a third-place bout (semis a0-a1, a2-a3), and a poomsae
 * category with a0 alone and a pair of a0 and a1.
 */
function setup(): State {
  let s = initialState();
  s = apply(s, { t: 'settings', settings: { ...s.settings, thirdPlace: true } });
  s = apply(s, { t: 'categoriesAdded', categories: [{ ...blankCategory('k', 'K'), name: 'K', format: 'bracket' }, { ...blankCategory('p', 'P'), name: 'P', format: 'score' }, { ...blankCategory('pp', 'P'), name: 'PP', format: 'score', type: 'pair' }] });
  const athletes = Array.from({ length: 4 }, (_, i) => ({ ...blankAthlete(`a${i}`), name: `A${i}`, club: `club${i}` }));
  const entries = [
    ...athletes.map(a => ({ id: `k${a.id}`, event: 'K' as const, type: 'single' as const, athleteIds: [a.id], label: '', categoryHint: '', withdrawn: false })),
    { id: 'pa0', event: 'P' as const, type: 'single' as const, athleteIds: ['a0'], label: '', categoryHint: '', withdrawn: false },
    { id: 'pa2', event: 'P' as const, type: 'single' as const, athleteIds: ['a2'], label: '', categoryHint: '', withdrawn: false },
    { id: 'pair', event: 'P' as const, type: 'pair' as const, athleteIds: ['a0', 'a1'], label: '', categoryHint: '', withdrawn: false },
  ];
  s = apply(s, { t: 'import', source: 't', athletes, entries });
  s = apply(s, { t: 'assign', changes: [['ka0', 'k'], ['ka1', 'k'], ['ka2', 'k'], ['ka3', 'k'], ['pa0', 'p'], ['pa2', 'p'], ['pair', 'pp']] });
  s = apply(s, { t: 'draw', categoryId: 'k', draw: { format: 'bracket', slots: ['ka0', 'ka1', 'ka2', 'ka3'], locked: true } });
  s = apply(s, { t: 'draw', categoryId: 'p', draw: { format: 'score', slots: ['pa0', 'pa2'], locked: true } });
  s = apply(s, { t: 'draw', categoryId: 'pp', draw: { format: 'score', slots: ['pair'], locked: true } });
  return s;
}

const semi = (s: State, who: string) => categoryBouts(s, 'k')!.bouts.find(b => b.label.kind === 'bout' && b.label.round === 1 && b.sides.includes(who))!;
const rec = (p: Partial<Incident> = {}): Incident => ({ id: 'i1', dayId: 'd1', at: 36000, athleteId: 'a0', name: 'A0', where: 'c1', place: '', what: '頭を打った', steps: [], note: '', by: '本部', ...p });

test('a doctor check is checked, numbered once, and stays at HQ', () => {
  let s = setup();
  const k = semi(s, 'ka0').key;
  const x = rec({ bout: { catId: 'k', key: k, text: '1-1 K' }, doctor: { ...blankDoctor(), decision: 'stop', name: ' 佐藤 医師 ', examAt: 36060, decidedAt: 36120, findings: '脳しんとうの疑い' } });
  s = ok(s, { t: 'incident', incident: x });
  assert.equal(s.incidents[0].no, 1);
  assert.equal(s.incidents[0].doctor!.name, '佐藤 医師');
  // A client cannot move the number; a new record takes the next one.
  s = ok(s, { t: 'incident', incident: { ...x, no: 9 } });
  assert.equal(s.incidents[0].no, 1);
  s = ok(s, { t: 'incident', incident: rec({ id: 'i2' }) });
  assert.equal(s.incidents[1].no, 2);
  const bad = (p: Partial<Incident>) => assert.notEqual(check(s, { t: 'incident', incident: { ...x, ...p } }), null, JSON.stringify(p));
  bad({ doctor: { ...x.doctor!, decision: 'maybe' as 'stop' } });
  bad({ doctor: { ...x.doctor!, decidedAt: 36000 } });              // decided before the exam began
  bad({ doctor: { ...x.doctor!, examAt: 86400 } });
  bad({ doctor: { ...x.doctor!, findings: 'x'.repeat(301) } });
  bad({ doctor: { ...x.doctor!, stopMarks: ['ka0', 'ka0'] } });
  bad({ bout: { catId: '', key: k, text: '' } });
  // Not decided yet, times not written: fine.
  assert.equal(check(s, { t: 'incident', incident: { ...x, doctor: blankDoctor() } }), null);
  // Marks are kept for a doctor stop only.
  s = ok(s, { t: 'incident', incident: { ...x, doctor: { ...x.doctor!, decision: 'continue', stopMarks: ['ka0'] } } });
  assert.deepEqual(s.incidents[0].doctor!.stopMarks, []);
  assert.equal(staffState(s).incidents.length, 0);
  assert.equal(publicState(s, true).incidents.length, 0);
});

test('a record from 0.5 (no number, no doctor) still loads and gets a number when saved again', () => {
  let s = setup();
  s = { ...s, incidents: [rec()] };
  assert.equal(check(s, { t: 'incident', incident: rec({ note: '病院へ' }) }), null);
  s = apply(s, { t: 'incident', incident: rec({ note: '病院へ' }) });
  assert.equal(s.incidents[0].no, 1);
});

test('after a doctor stop in a semi-final: its result, then the third-place bout, then the other entries', () => {
  let s = setup();
  const k = semi(s, 'ka0').key;
  const x = rec({ bout: { catId: 'k', key: k, text: '' }, doctor: { ...blankDoctor(), decision: 'stop' } });
  let plan = stopPlan(s, x);
  assert.deepEqual(plan.map(i => i.k), ['bout', 'withdraw', 'withdraw']);
  assert.deepEqual(plan[0], { k: 'bout', catId: 'k', key: k, entryId: 'ka0', opponent: 'ka1', done: false });
  assert.deepEqual(plan.slice(1).map(i => i.k === 'withdraw' && [i.entryId, i.team, i.done]), [['pa0', false, false], ['pair', true, false]]);
  // HQ puts in the opponent's win (RSC): a semi-final loser still has the third-place bout ahead.
  s = ok(s, { t: 'result', categoryId: 'k', bout: k, result: res('ka1', 'rsc') });
  plan = stopPlan(s, x);
  assert.equal(plan[0].k === 'bout' && plan[0].done, true);
  const next = plan.find(i => i.k === 'next');
  assert.ok(next && next.k === 'next' && next.entryId === 'ka0' && next.ready.length === 0 && !next.marked);
  // Marked; once the other semi-final is in, the third-place bout can be given as WDR.
  const marked = { ...x, doctor: { ...x.doctor!, stopMarks: ['ka0'] } };
  s = ok(s, { t: 'incident', incident: marked });
  s = ok(s, { t: 'result', categoryId: 'k', bout: semi(s, 'ka2').key, result: res('ka3') });
  const n2 = stopPlan(s, s.incidents[0]).find(i => i.k === 'next');
  assert.ok(n2 && n2.k === 'next' && n2.marked && n2.ready.length === 1 && n2.ready[0].opponent === 'ka2');
  assert.equal(stopMarked(s).get('ka0'), 1);
  s = ok(s, { t: 'result', categoryId: 'k', bout: n2.ready[0].key, result: res('ka2', 'wdr') });
  assert.equal(stopPlan(s, s.incidents[0]).some(i => i.k === 'next'), false);
  // Withdrawing the poomsae entry shows as done.
  s = ok(s, { t: 'withdrawn', entryId: 'pa0', withdrawn: true });
  assert.deepEqual(stopPlan(s, s.incidents[0]).filter(i => i.k === 'withdraw').map(i => i.k === 'withdraw' && i.done), [true, false]);
});

test('a winner stopped after the bout: the final is next, and a poomsae score already given needs nothing', () => {
  let s = setup();
  s = ok(s, { t: 'result', categoryId: 'k', bout: semi(s, 'ka0').key, result: res('ka0') });
  s = ok(s, { t: 'score', categoryId: 'p', entryId: 'pa0', score: 7.5, at: 36000 });
  const x = rec({ doctor: { ...blankDoctor(), decision: 'stop' } });
  let plan = stopPlan(s, x);
  assert.deepEqual(plan.map(i => [i.k, i.entryId]), [['next', 'ka0'], ['withdraw', 'pair']]);
  s = ok(s, { t: 'result', categoryId: 'k', bout: semi(s, 'ka2').key, result: res('ka2') });
  plan = stopPlan(s, x);
  const n = plan[0];
  assert.ok(n.k === 'next' && n.ready.length === 1 && n.ready[0].opponent === 'ka2');
  // No athlete, no list.
  assert.deepEqual(stopPlan(s, rec({ athleteId: '' })), []);
});

test('the bouts an athlete is in, for picking the record\'s bout (a group of one has none)', () => {
  const s = setup();
  const xs = athleteBouts(s, 'a0');
  assert.deepEqual(xs.map(x => [x.catId, x.entryId, x.bout.label.kind]).sort(), [['k', 'ka0', 'bout'], ['p', 'pa0', 'score']]);
});
