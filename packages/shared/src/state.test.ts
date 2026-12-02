import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boutSeconds, checkDays, checkSettings, DEFAULT_SETTINGS, defaultDay } from './settings.ts';
import { apply, check, initialState, replay, type Action } from './state.ts';

test('bout estimate: 3 x 2:00 with 30% slack, 1:00 breaks, 1:30 change-over', () => {
  // 360 * 1.3 = 468, + 120 + 90 = 678, up to the half minute = 690
  assert.equal(boutSeconds(DEFAULT_SETTINGS.bout), 690);
  assert.equal(boutSeconds({ rounds: 1, roundSec: 60, breakSec: 60, slackPct: 0, changeSec: 0 }), 60);
});

test('default settings and day are valid', () => {
  assert.deepEqual(checkSettings(DEFAULT_SETTINGS), []);
  assert.deepEqual(checkDays([defaultDay()], 'KP'), []);
});

test('settings out of range are named by field', () => {
  const bad = { ...DEFAULT_SETTINGS, cap: 0, bout: { ...DEFAULT_SETTINGS.bout, rounds: 9 }, mainFinalsFrom: '25:00' };
  assert.deepEqual(checkSettings(bad).map(p => p.field).sort(), ['bout.rounds', 'cap', 'mainFinalsFrom']);
});

test('days: a fixed split needs both events and a court of each kind', () => {
  const d = { ...defaultDay(), courts: 4, poomsaeCourts: 1 };
  assert.deepEqual(checkDays([d], 'KP'), []);
  assert.equal(checkDays([d], 'K')[0].field, 'days.0.poomsaeCourts');
  assert.equal(checkDays([{ ...d, poomsaeCourts: 4 }], 'KP')[0].field, 'days.0.poomsaeCourts');
});

test('days: end target after the start, dates in order, ids unique', () => {
  const a = { ...defaultDay('a'), date: '2027-03-01' };
  const b = { ...defaultDay('b'), date: '2027-03-02', endTarget: '08:00' };
  assert.deepEqual(checkDays([a, b], 'KP').map(p => p.field), ['days.1.endTarget']);
  assert.deepEqual(checkDays([b, { ...a, endTarget: '' }].map(d => ({ ...d, endTarget: '' })), 'KP').map(p => p.code), ['order']);
  assert.equal(checkDays([a, { ...a }], 'KP')[0].code, 'duplicate');
  assert.equal(checkDays([], 'KP')[0].code, 'range');
});

test('switching to one event is refused while a day has a fixed split', () => {
  let s = initialState();
  s = apply(s, { t: 'days', days: [{ ...defaultDay(), poomsaeCourts: 1 }] });
  assert.equal(check(s, { t: 'settings', settings: { ...s.settings, events: 'K' } })?.code, 'invalid');
});

test('replay skips actions that no longer check, and keeps the rest', () => {
  const good: Action = { t: 'settings', settings: { ...DEFAULT_SETTINGS, name: 'Spring Open' } };
  const bad = { t: 'days', days: [] } as Action;
  const unknown = { t: 'fromTheFuture' } as unknown as Action;
  const { state, skipped } = replay([good, bad, unknown]);
  assert.equal(state.settings.name, 'Spring Open');
  assert.equal(state.days.length, 1);
  assert.equal(skipped, 2);
});
