import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshChecklist, type CheckItem } from './checklist.ts';
import { publicState } from './public.ts';
import { apply, check, initialState, type Action, type State } from './state.ts';

const ok = (s: State, a: Action) => { const r = check(s, a); assert.equal(r, null, JSON.stringify(r)); return apply(s, a); };

test('the checklist: saved whole, ticked, cleared for a new tournament; what is refused', () => {
  let s = initialState();
  assert.equal(s.checklist, null);
  const items: CheckItem[] = [{ id: 'a', phase: 'before', text: ' 会場 ', done: false }, { id: 'b', phase: 'after', text: '片付け', done: true }];
  assert.notEqual(check(s, { t: 'checked', id: 'a', done: true }), null);
  s = ok(s, { t: 'checklist', items });
  assert.equal(s.checklist![0].text, '会場');
  s = ok(s, { t: 'checked', id: 'a', done: true });
  assert.deepEqual(s.checklist!.map(x => x.done), [true, true]);
  assert.deepEqual(freshChecklist(s.checklist!).map(x => x.done), [false, false]);
  const bad = (a: Action) => assert.notEqual(check(s, a), null, JSON.stringify(a));
  bad({ t: 'checked', id: 'zz', done: true });
  bad({ t: 'checklist', items: [{ id: 'a', phase: 'before', text: ' ', done: false }] });
  bad({ t: 'checklist', items: [{ id: 'a', phase: 'soon' as 'day', text: 'x', done: false }] });
  bad({ t: 'checklist', items: [items[0], items[0]] });
  bad({ t: 'checklist', items: [{ id: 'a', phase: 'day', text: 'x'.repeat(101), done: false }] });
  assert.equal(publicState(s, true).checklist, null);
});
