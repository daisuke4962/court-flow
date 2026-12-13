import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import {
  apply, blankAthlete, blankCategory, boutKey, dayTimetable, initialState,
  type Action, type DevicesReply, type StaffReply, type StaffRole,
} from '@court-flow/shared';
import { StaffAccess, permitted } from './staff.ts';

test('roles follow bout assignments, desk plans and HQ settings', () => {
  let s = initialState();
  const court: StaffRole = { kind: 'court', court: 0 };
  const other: StaffRole = { kind: 'court', court: 1 };
  const waiting: StaffRole = { kind: 'waiting' };
  const desk: StaffRole = { kind: 'reception', desk: 1 };
  const awards: StaffRole = { kind: 'awards' };
  const put = (a: Action) => { s = apply(s, a); };
  const can = (r: StaffRole, a: Action) => permitted(s, r, 'device', a);
  put({ t: 'categoriesAdded', categories: [
    { ...blankCategory('a'), format: 'bracket' }, { ...blankCategory('b', 'P'), format: 'score' },
  ] });
  const ids = ['1', '2', '3', '4'];
  put({ t: 'import', source: 'test', athletes: ids.map(id => ({ ...blankAthlete(id), club: id })),
    entries: ids.map(id => ({ id, athleteIds: [id], type: 'single', event: +id < 3 ? 'K' : 'P', label: '', categoryHint: '', withdrawn: false })) });
  put({ t: 'assign', changes: ids.map(id => [id, +id < 3 ? 'a' : 'b']) });
  put({ t: 'draw', categoryId: 'a', draw: { format: 'bracket', slots: ['1', '2'], locked: true } });
  put({ t: 'draw', categoryId: 'b', draw: { format: 'score', slots: ['3', '4'], locked: true } });
  put({ t: 'plan', dayId: 'd1', plan: { courts: [['a'], ['b'], [], []], how: 'hand' } });
  const tt = dayTimetable(s, 'd1')!;
  const bout = boutKey(tt.M.tasks[tt.bouts.find(b => b.catId === 'a')!.task]);
  const result: Action = { t: 'result', categoryId: 'a', bout, result: { winner: '1', at: 1, method: 'pts' } };
  const undo: Action = { t: 'resultRemoved', categoryId: 'a', bout };
  const score: Action = { t: 'score', categoryId: 'b', entryId: '3', score: 7, at: 1 };
  const arrived: Action = { t: 'arrived', categoryId: 'a', bout, entryId: '1', here: true, at: 1 };
  const checkin: Action = { t: 'checkin', dayId: 'd1', athleteId: '1', here: true, at: 1 };
  const give: Action = { t: 'awarded', categoryId: 'a', done: true, at: 1 };
  for (const a of [result, undo, arrived]) {
    assert.ok(can(court, a));
    assert.ok(!can(other, a));
  }
  assert.ok(!can(court, { ...undo, bout: 'missing' }));
  assert.ok(can(other, score) && !can(court, score));
  assert.ok(can(waiting, arrived) && !can(waiting, result));
  assert.ok(can(awards, give) && !can(awards, checkin) && !can(court, give));
  assert.ok(can(desk, checkin) && !can(desk, { ...checkin, allow: true }));
  put({ t: 'desks', dayId: 'd1', plan: { count: 2, by: 'club', of: { '1': 2 } } });
  assert.ok(!can(desk, checkin) && can({ kind: 'reception', desk: 2 }, checkin));
  put({ t: 'settings', settings: { ...s.settings, resultEntry: 'hq' } });
  assert.ok(!can(court, result) && !can(other, score) && can(court, arrived));
});

test('pairing survives restart, stores no device secret and drops removed assignments', t => {
  const dir = mkdtempSync(join(tmpdir(), 'cf-staff-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const s = initialState();
  const access = new StaffAccess(dir, 'one');
  access.sync(s);
  const { invite } = access.devices()[1];
  const secret = '1'.repeat(64);
  const token = invite + '.' + secret;
  assert.ok(!access.authenticate(token));
  assert.ok(access.authenticate(token, true));
  assert.ok(!readFileSync(join(dir, 'one.staff.json'), 'utf8').includes(secret));
  const reopened = new StaffAccess(dir, 'one');
  reopened.sync(s);
  assert.ok(reopened.authenticate(token));
  reopened.sync({ ...s, days: [{ ...s.days[0], courts: 1 }] });
  reopened.sync(s);
  assert.ok(!reopened.authenticate(token, true));
});

test('HTTP and WebSocket credentials are device and tournament specific', { timeout: 20000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'cf-access-'));
  const child = spawn(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('./index.ts', import.meta.url))], {
    windowsHide: true, env: { ...process.env, CF_PORT: '0', CF_DATA_DIR: dir }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(async () => {
    if (child.exitCode === null) { const done = once(child, 'exit'); child.kill(); await done; }
    rmSync(dir, { recursive: true, force: true });
  });
  const base = await new Promise<string>((resolve, reject) => {
    child.once('exit', () => reject(new Error('server stopped')));
    child.stdout.on('data', data => {
      const port = /localhost:(\d+)/.exec(String(data))?.[1];
      if (port) resolve('http://127.0.0.1:' + port);
    });
  });
  const api = async (path: string, token = '', body?: unknown, status = 200) => {
    const response = await fetch(base + '/api/' + path, {
      method: body === undefined ? 'GET' : 'POST', body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    });
    const data = await response.json();
    assert.equal(response.status, status, path + ' ' + data.error);
    return data;
  };
  const { file, devices }: DevicesReply = await api('devices');
  const invite = devices[0].invite;
  const first = invite + '.' + '1'.repeat(64);
  await api('staff/state?k=legacy', '', undefined, 403);
  await api('staff/state', first, undefined, 403);
  const initial: StaffReply = await api('staff/pair', first, {});
  assert.deepEqual(initial.role, { kind: 'court', court: 0 });
  await api('staff/pair', invite + '.' + '2'.repeat(64), {}, 403);
  const extra: DevicesReply = await api('devices/newKey', '', { file, op: 'add', invite });
  const second = extra.devices[1].invite + '.' + '3'.repeat(64);
  await api('staff/pair', second, {});
  const socket = new WebSocket(base.replace('http:', 'ws:') + '/ws', ['staff', first]);
  await once(socket, 'open');
  const closed = once(socket, 'close');
  assert.equal(socket.protocol, 'staff');
  const act = (k: string, action: Action, status = 200) => api('staff/act', k, { action }, status);
  const call: Action = { t: 'call', call: { id: 'a', from: 'c1', at: 1, kind: 'injury', text: '' } };
  await act(first, { ...call, call: { ...call.call, from: 'c2' } }, 403);
  await act(first, { t: 'awarded', categoryId: 'x', done: true, at: 1 }, 403);
  const result: StaffReply = await act(first, call);
  const close: Action = { t: 'callState', id: result.state.calls[0].id, state: 'done', at: 2 };
  await act(second, close, 403);
  await act(first, close);
  assert.equal((await api('staff/state', second)).state.calls.length, 0);
  await api('devices/newKey', '', { file, op: 'replace', invite });
  assert.equal((await closed)[0], 4003);
  await api('staff/pair', first, {}, 403);
  await api('staff/state', second);
  const ws2 = new WebSocket(base.replace('http:', 'ws:') + '/ws', ['staff', second]);
  await once(ws2, 'open');
  const closed2 = once(ws2, 'close');
  await api('files/practice', '', { day: 'd1', start: 0 });
  assert.equal((await closed2)[0], 4003);
  await api('staff/state', second, undefined, 403);
  await api('devices/newKey', '', { file, op: 'reset' }, 409);
  await api('files/open', '', { file });
  await api('staff/state', second);
  await api('devices/newKey', '', { file, op: 'reset' });
  await api('staff/state', second, undefined, 403);
  await api('files/new', '', { keepSettings: true });
  assert.notEqual((await api('devices')).devices[0].invite, invite);
});
