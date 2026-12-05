import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Incident } from './incidents.ts';
import { blankAthlete } from './entries.ts';
import { publicState, staffState } from './public.ts';
import { apply, check, initialState, type Action, type State } from './state.ts';

const ok = (s: State, a: Action) => { const r = check(s, a); assert.equal(r, null, JSON.stringify(r)); return apply(s, a); };

test('an accident record: written, corrected, kept when its athlete goes, never sent beyond HQ', () => {
  let s = initialState();
  s = ok(s, { t: 'athlete', athlete: { ...blankAthlete('a1'), id: 'a1', name: '山田 太郎', kana: 'やまだ たろう', club: '東道場', birth: '2014-05-01' } });
  const x: Incident = { id: 'i1', dayId: 'd1', at: 37800, athleteId: 'a1', name: '山田 太郎', where: 'c2', place: 'ignored', what: ' 右足首 ', steps: ['stopped', 'firstAid'], note: '', by: '本部' };
  s = ok(s, { t: 'incident', incident: x });
  assert.deepEqual([s.incidents[0].what, s.incidents[0].place, s.incidents[0].steps], ['右足首', '', ['firstAid', 'stopped']]);
  s = ok(s, { t: 'incident', incident: { ...x, note: '病院へ' } });
  assert.equal(s.incidents.length, 1);
  const bad = (p: Partial<Incident>) => assert.notEqual(check(s, { t: 'incident', incident: { ...x, ...p } }), null, JSON.stringify(p));
  bad({ dayId: 'nope' });
  bad({ at: 86400 });
  bad({ athleteId: 'zz' });
  bad({ name: ' ' });
  bad({ what: '' });
  bad({ where: 'c9' });
  bad({ steps: ['firstAid', 'firstAid'] });
  bad({ steps: ['pray' as 'firstAid'] });
  assert.equal(publicState(s, true).incidents.length, 0);
  assert.equal(staffState(s).incidents.length, 0);
  s = ok(s, { t: 'athleteRemoved', id: 'a1' });
  assert.deepEqual([s.incidents[0].athleteId, s.incidents[0].name], ['', '山田 太郎']);
  s = ok(s, { t: 'incidentRemoved', id: 'i1' });
  assert.equal(s.incidents.length, 0);
});
