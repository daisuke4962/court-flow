import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Backup } from './backup.ts';
import { Store } from './store.ts';

const temp = () => mkdtempSync(join(tmpdir(), 'cf-backup-'));

test('the record is copied to the chosen folder, the folder is kept, and later changes follow', async () => {
  const data = temp(), out = join(temp(), 'copy');
  try {
    const store = new Store(data);
    store.append(1, { t: 'settings', settings: { name: 'A' } } as never);
    const b = new Backup(join(data, 'backup.json'), () => store.file, store.dir);
    assert.equal(b.status().state, 'off');
    const r = await b.setDir(out);
    assert.ok(typeof r === 'object' && r.state === 'ok');
    const copy = join(out, store.name);
    assert.equal(readFileSync(copy, 'utf8'), readFileSync(store.file, 'utf8'));
    store.append(2, { t: 'settings', settings: { name: 'B' } } as never);
    await b.run();
    assert.equal(readFileSync(copy, 'utf8'), readFileSync(store.file, 'utf8'));
    assert.deepEqual(readdirSync(out), [store.name]);   // no .tmp left behind
    // The folder is remembered.
    assert.equal(new Backup(join(data, 'backup.json'), () => store.file, store.dir).status().dir, out);
  } finally {
    rmSync(data, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
  }
});

test('a folder that cannot be used is refused, and a failed copy says so', async () => {
  const data = temp();
  try {
    const store = new Store(data);
    const b = new Backup(join(data, 'backup.json'), () => store.file, store.dir);
    assert.equal(await b.setDir('relative\\path'), 'bad');
    assert.equal(await b.setDir(store.dir), 'own');
    // A file where the folder should be.
    const blocker = join(data, 'blocker');
    writeFileSync(blocker, 'x');
    assert.equal(await b.setDir(join(blocker, 'sub')), 'unwritable');
    // The folder goes away after it was chosen (a stick pulled out): an error, not a crash.
    const out = join(data, 'out');
    await b.setDir(out);
    rmSync(out, { recursive: true, force: true });
    writeFileSync(out, 'now a file');
    await b.run();
    assert.equal(b.status().state, 'error');
    // Back again: the next copy clears the error.
    rmSync(out, { force: true });
    await b.run();
    assert.equal(b.status().state, 'ok');
    await b.setDir('');
    assert.equal(b.status().state, 'off');
  } finally {
    rmSync(data, { recursive: true, force: true });
  }
});

test('a record taken in keeps its name, is not taken twice, and never overwrites a different one', () => {
  const a = temp(), b = temp();
  try {
    const sa = new Store(a);
    sa.append(1, { t: 'settings', settings: { name: 'A' } } as never);
    const bytes = readFileSync(sa.file);
    const sb = new Store(b);
    const name = 'tournament-20200101-090000.jsonl';   // a name sb does not have
    // Not a record.
    assert.equal(sb.importRecord('x.jsonl', Buffer.from('hello\n')), null);
    // Under its own name.
    const r1 = sb.importRecord(name, bytes)!;
    assert.deepEqual(r1, { file: name, renamed: false, same: false });
    assert.ok(readFileSync(join(sb.dir, name)).equals(bytes));
    // The same again: nothing new.
    assert.deepEqual(sb.importRecord(name, bytes), { file: name, renamed: false, same: true });
    // A different record under that name: saved beside it.
    const other = Buffer.concat([bytes, Buffer.from(JSON.stringify({ at: '', rev: 2, a: { t: 'settings', settings: { name: 'C' } } }) + '\n')]);
    const r3 = sb.importRecord(name, other)!;
    assert.equal(r3.renamed, true);
    assert.notEqual(r3.file, name);
    assert.ok(readFileSync(join(sb.dir, name)).equals(bytes));
    assert.ok(existsSync(join(sb.dir, r3.file)));
    // A restart opens the record that was open, not the newest one taken in.
    const before = sb.name;
    assert.equal(new Store(b).name, before);
    sb.open(name);
    assert.equal(new Store(b).name, name);
  } finally {
    rmSync(a, { recursive: true, force: true });
    rmSync(b, { recursive: true, force: true });
  }
});

test('a practice copy holds the same actions, says it is practice, and leaves the real record alone', () => {
  const data = temp();
  try {
    const s = new Store(data);
    s.append(1, { t: 'settings', settings: { name: 'Real' } } as never);
    const real = s.name;
    const realBytes = readFileSync(s.file);
    s.startPractice(9 * 3600);
    assert.notEqual(s.name, real);
    const r = s.read();
    assert.deepEqual(s.practice, { of: real, start: 9 * 3600 });
    assert.equal(r.actions.length, 1);
    s.append(2, { t: 'settings', settings: { name: 'Practice' } } as never);
    assert.ok(readFileSync(join(s.dir, real)).equals(realBytes));
    // Practising again copies the real record, not the practice one.
    const first = s.name;
    s.startPractice(10 * 3600);
    s.read();
    assert.deepEqual(s.practice, { of: real, start: 10 * 3600 });
    assert.equal(s.read().actions.length, 1);
    // The list marks practice copies; a practice copy that is not open can be put away, the real one cannot.
    const list = s.list(() => '');
    assert.equal(list.find(f => f.file === real)?.practice, false);
    assert.equal(list.find(f => f.file === first)?.practice, true);
    assert.equal(s.trash(real), false);
    assert.equal(s.trash(s.name), false);   // open
    assert.equal(s.trash(first), true);
    assert.ok(existsSync(join(data, 'trash', first)));
    // Back to the real one: not practice.
    s.open(real);
    s.read();
    assert.equal(s.practice, null);
  } finally {
    rmSync(data, { recursive: true, force: true });
  }
});
