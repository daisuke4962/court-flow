import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addCall, MAX_CALLS, type HelpCall } from './messages.ts';
import { publicState } from './public.ts';
import { apply, check, initialState, type Action, type State } from './state.ts';

const ok = (s: State, a: Action) => { const r = check(s, a); assert.equal(r, null, JSON.stringify(r)); return apply(s, a); };

test('a call to HQ: sent, answered, closed; what is refused', () => {
  let s = initialState();
  s = ok(s, { t: 'call', call: { id: 'k1', at: 36000, from: 'c2', kind: 'referee', text: ' ' } });
  assert.deepEqual(s.calls[0], { id: 'k1', at: 36000, from: 'c2', kind: 'referee', text: '', state: 'open' });
  const bad = (a: Action) => assert.notEqual(check(s, a), null, JSON.stringify(a));
  bad({ t: 'call', call: { id: 'k1', at: 1, from: 'c2', kind: 'referee', text: '' } });
  bad({ t: 'call', call: { id: 'k2', at: 1, from: 'hq', kind: 'referee', text: '' } });
  bad({ t: 'call', call: { id: 'k2', at: 1, from: 'c9', kind: 'referee', text: '' } });
  bad({ t: 'call', call: { id: 'k2', at: 1, from: 'waiting', kind: 'fire' as 'other', text: '' } });
  bad({ t: 'call', call: { id: 'k2', at: 1, from: 'waiting', kind: 'other', text: '' } });
  bad({ t: 'call', call: { id: 'k2', at: 1, from: 'waiting', kind: 'other', text: 'x'.repeat(101) } });
  s = ok(s, { t: 'callState', id: 'k1', state: 'going', at: 36060 });
  bad({ t: 'callState', id: 'k1', state: 'going', at: 36070 });
  s = ok(s, { t: 'callState', id: 'k1', state: 'done', at: 36300 });
  assert.deepEqual([s.calls[0].state, s.calls[0].goingAt, s.calls[0].doneAt], ['done', 36060, 36300]);
  bad({ t: 'callState', id: 'k1', state: 'done', at: 36400 });
  bad({ t: 'callState', id: 'nope', state: 'done', at: 36400 });
});

test('the record keeps the newest calls, dropping closed ones first', () => {
  const mk = (i: number, state: HelpCall['state']): HelpCall => ({ id: `x${i}`, at: i, from: 'c1', kind: 'other', text: 't', state });
  let calls: HelpCall[] = [mk(0, 'open'), ...Array.from({ length: MAX_CALLS - 1 }, (_, i) => mk(i + 1, 'done'))];
  calls = addCall(calls, mk(9999, 'open'));
  assert.equal(calls.length, MAX_CALLS);
  assert.equal(calls[0].id, 'x0');
  assert.equal(calls[1].id, 'x2');
});

test('notices: added, changed, removed; the screens see only theirs, never the calls', () => {
  let s = initialState();
  s = ok(s, { t: 'notice', notice: { id: 'n1', at: 1, text: '昼休み 12:00〜12:45', screens: true } });
  s = ok(s, { t: 'notice', notice: { id: 'n2', at: 2, text: '係は本部へ', screens: false } });
  s = ok(s, { t: 'notice', notice: { id: 'n2', at: 3, text: '係は本部へ集まってください', screens: false } });
  assert.deepEqual(s.notices.map(n => n.text), ['昼休み 12:00〜12:45', '係は本部へ集まってください']);
  assert.notEqual(check(s, { t: 'notice', notice: { id: 'n3', at: 1, text: '  ', screens: true } }), null);
  s = ok(s, { t: 'call', call: { id: 'k1', at: 1, from: 'reception', kind: 'injury', text: '' } });
  const p = publicState(s, true);
  assert.deepEqual(p.notices.map(n => n.id), ['n1']);
  assert.deepEqual(p.calls, []);
  s = ok(s, { t: 'noticeRemoved', id: 'n1' });
  assert.deepEqual(s.notices.map(n => n.id), ['n2']);
  assert.notEqual(check(s, { t: 'noticeRemoved', id: 'n1' }), null);
});
