import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onDuty, type Duty } from './roster.ts';
import { publicState } from './public.ts';
import { apply, check, initialState, type Action, type State } from './state.ts';

const ok = (s: State, a: Action) => { const r = check(s, a); assert.equal(r, null, JSON.stringify(r)); return apply(s, a); };

test('who does what: saved whole, checked, found by role, kept when its day goes', () => {
  let s = initialState();
  s = ok(s, { t: 'days', days: [s.days[0], { ...s.days[0], id: 'd2' }] });
  const d = (p: Partial<Duty>): Duty => ({ id: 'x', dayId: '', role: 'court', court: 1, task: '記録', name: '佐藤', from: '', to: '', note: '', ...p });
  s = ok(s, { t: 'roster', duties: [d({ id: 'a', name: ' 佐藤 ' }), d({ id: 'b', court: 2, dayId: 'd2', from: '09:00', to: '12:00' }), d({ id: 'c', role: 'hq', court: 0 })] });
  assert.equal(s.roster[0].name, '佐藤');
  assert.deepEqual(onDuty(s.roster, 'court', 'd1', 2).map(x => x.id), []);
  assert.deepEqual(onDuty(s.roster, 'court', 'd2', 2).map(x => x.id), ['b']);
  assert.deepEqual(onDuty(s.roster, 'court', null, 1).map(x => x.id), ['a']);
  const bad = (p: Partial<Duty>) => assert.notEqual(check(s, { t: 'roster', duties: [d(p)] }), null, JSON.stringify(p));
  bad({ name: ' ' });
  bad({ court: 0 });
  bad({ role: 'hq', court: 1 });
  bad({ dayId: 'nope' });
  bad({ from: '12:00', to: '09:00' });
  bad({ from: '9:00' });
  bad({ role: 'referee' as 'other', court: 0 });
  assert.notEqual(check(s, { t: 'roster', duties: [d({}), d({})] }), null);
  assert.equal(publicState(s, true).roster.length, 0);
  s = ok(s, { t: 'days', days: [s.days[0]] });
  assert.equal(s.roster.find(x => x.id === 'b')!.dayId, '');
});
