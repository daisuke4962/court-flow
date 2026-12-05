import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boutSeconds, DEFAULT_BOUT } from './settings.ts';
import { carriedTimes, poomsaeSetting, slackFor } from './timing.ts';
import { initialState } from './state.ts';

test('carried times: the stoppage share that gives a bout time, poomsae in steps, nothing from no results', () => {
  // 3 x 2:00, 1:00 breaks, 1:30 change: 0% gives 9:30, 30% gives 11:18 (11:30 on the timetable).
  assert.equal(slackFor(DEFAULT_BOUT, 570), 0);
  assert.equal(slackFor(DEFAULT_BOUT, 678), 30);
  assert.equal(slackFor(DEFAULT_BOUT, 400), 0);
  assert.equal(slackFor(DEFAULT_BOUT, 3000), 100);
  const s = slackFor(DEFAULT_BOUT, 760);
  assert.ok(Math.abs(boutSeconds({ ...DEFAULT_BOUT, slackPct: s }) - 760) <= 30, String(s));
  assert.equal(poomsaeSetting(172), 165);
  assert.equal(poomsaeSetting(20), 60);
  assert.deepEqual(carriedTimes(initialState()), { K: null, P: null });
});
