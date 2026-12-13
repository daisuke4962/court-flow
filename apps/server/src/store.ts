// The record on disk: one JSON Lines file per tournament, only ever appended to. The first line says
// what the file is; every other line is one action. Replaying the actions gives the tournament.
//
// Each line is written and flushed to the disk (fsync) before the change is confirmed to the page, so
// a power cut loses at most the action that was being written, and a line cut short is skipped on
// replay instead of stopping it.
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, writeFileSync, writeSync } from 'node:fs';
import { basename, join } from 'node:path';
import { SCHEMA, type Action, type FileInfo } from '@court-flow/shared';

/** `practice`: this record is a practice copy of `of`, its clock starting at `start` (seconds from midnight). */
interface Header { t: 'record'; app: 'court-flow'; schema: number; startedAt: string; practice?: { of: string; start: number } }
interface Line { at: string; rev: number; a: Action }

const NAME = /^tournament-(\d{8})-(\d{6})\.jsonl$/;

export class Store {
  readonly dir: string;
  file: string;
  /** The record ends in a line cut short (a crash mid-write): the next write starts on a new line. */
  private cutShort = false;
  /** Set (by read) when the open record is a practice copy. */
  practice: { of: string; start: number } | null = null;
  private root: string;

  /** Which record was open, so a restart opens it again (not merely the newest, which may be one taken in). */
  private mark: string;

  constructor(dataDir: string) {
    this.root = dataDir;
    this.dir = join(dataDir, 'tournaments');
    mkdirSync(this.dir, { recursive: true });
    this.mark = join(dataDir, 'current.txt');
    let open = '';
    try { open = readFileSync(this.mark, 'utf8').trim(); } catch { /* none yet */ }
    this.file = NAME.test(open) && existsSync(join(this.dir, open)) ? join(this.dir, open) : this.latest() ?? this.fresh();
    this.remember();
  }

  private remember() {
    try { writeFileSync(this.mark, basename(this.file)); } catch (e) { console.error('record: could not note the open one', e); }
  }

  get name() { return basename(this.file); }

  private names(): string[] {
    return readdirSync(this.dir).filter(f => NAME.test(f)).sort();
  }

  /** The newest tournament file. Names carry the time they were started, so they sort by it. */
  private latest(): string | null {
    const files = this.names();
    return files.length ? join(this.dir, files[files.length - 1]) : null;
  }

  /** A file name for a record started now, not yet taken. */
  private freeName(): { file: string; d: Date } {
    const p = (n: number) => String(n).padStart(2, '0');
    for (let t = Date.now(); ; t += 1000) {
      const d = new Date(t);
      const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
      const file = join(this.dir, `tournament-${stamp}.jsonl`);
      // Never give a new record an old record's device registry (e.g. after trashing practice).
      if (!existsSync(file) && !existsSync(join(this.root, basename(file) + '.staff.json'))) return { file, d };
    }
  }

  /** A new, empty record (just its header). */
  private fresh(): string {
    const { file, d } = this.freeName();
    const header: Header = { t: 'record', app: 'court-flow', schema: SCHEMA, startedAt: d.toISOString() };
    this.write(file, JSON.stringify(header));
    return file;
  }

  /**
   * Takes in a record from elsewhere (a backup copy). It keeps its name unless a different record has
   * it; then it gets a new one, so nothing here is overwritten. Null if the bytes are not a record.
   */
  importRecord(name: string, bytes: Buffer): { file: string; renamed: boolean; same: boolean } | null {
    const text = bytes.toString('utf8');
    const first = text.split('\n').find(l => l.trim());
    try {
      const h = JSON.parse(first ?? '') as Partial<Header>;
      if (h.t !== 'record' || h.app !== 'court-flow') return null;
    } catch { return null; }
    let file = NAME.test(name) ? join(this.dir, name) : '';
    if (file && existsSync(file)) {
      if (readFileSync(file).equals(bytes)) return { file: name, renamed: false, same: true };
      file = '';
    }
    if (file && existsSync(join(this.root, basename(file) + '.staff.json'))) file = '';
    const renamed = !file;
    if (!file) file = this.freeName().file;
    const fd = openSync(file + '.tmp', 'w');
    try { writeSync(fd, bytes); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(file + '.tmp', file);
    return { file: basename(file), renamed, same: false };
  }

  /** The actions written so far, in order. A damaged line is skipped and counted. */
  read(): { actions: Action[]; damaged: number; newer: boolean } {
    const actions: Action[] = [];
    let damaged = 0;
    let newer = false;
    if (!existsSync(this.file)) return { actions, damaged, newer };
    const text = readFileSync(this.file, 'utf8');
    this.cutShort = text.length > 0 && !text.endsWith('\n');
    this.practice = null;
    for (const raw of text.split('\n')) {
      if (!raw.trim()) continue;
      let v: unknown;
      try { v = JSON.parse(raw); } catch { damaged++; continue; }
      const o = v as Partial<Header & Line>;
      if (o.t === 'record') {
        if ((o.schema ?? 0) > SCHEMA) newer = true;
        if (o.practice && typeof o.practice.of === 'string' && Number.isFinite(o.practice.start)) this.practice = o.practice;
        continue;
      }
      if (o.a && typeof o.a === 'object') actions.push(o.a as Action);
      else damaged++;
    }
    return { actions, damaged, newer };
  }

  append(rev: number, a: Action) {
    const line: Line = { at: new Date().toISOString(), rev, a };
    this.write(this.file, JSON.stringify(line));
  }

  private write(file: string, text: string) {
    const fd = openSync(file, 'a');
    try {
      // Never glue a new line onto one a crash cut short: both would be lost.
      writeSync(fd, (file === this.file && this.cutShort ? '\n' : '') + text + '\n');
      fsyncSync(fd);
      if (file === this.file) this.cutShort = false;
    } finally {
      closeSync(fd);
    }
  }

  /**
   * A practice copy of the open record (of the real one, if a practice copy is open), opened. Its clock
   * starts at `start`. The real record is not touched.
   */
  startPractice(start: number): string {
    const of = this.practice?.of ?? this.name;
    const src = join(this.dir, of);
    const lines = existsSync(src) ? readFileSync(src, 'utf8').split('\n').filter(raw => {
      if (!raw.trim()) return false;
      try { return (JSON.parse(raw) as Partial<Header>).t !== 'record'; } catch { return false; }
    }) : [];
    const { file, d } = this.freeName();
    const header: Header = { t: 'record', app: 'court-flow', schema: SCHEMA, startedAt: d.toISOString(), practice: { of, start } };
    const fd = openSync(file + '.tmp', 'w');
    try { writeSync(fd, [JSON.stringify(header), ...lines].join('\n') + '\n'); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(file + '.tmp', file);
    this.file = file;
    this.cutShort = false;
    this.remember();
    return basename(file);
  }

  /** Puts a practice copy aside (into trash/ beside the records), unless it is open. False if it is not one. */
  trash(name: string): boolean {
    if (!NAME.test(name) || !this.names().includes(name) || join(this.dir, name) === this.file || !headerOf(join(this.dir, name))?.practice) return false;
    const bin = join(this.root, 'trash');
    mkdirSync(bin, { recursive: true });
    renameSync(join(this.dir, name), join(bin, name));
    return true;
  }

  /** Starts a new file; the old one stays as it is. */
  startNew() { this.file = this.fresh(); this.cutShort = false; this.remember(); }

  /** Opens an existing record by its file name. False if there is no such record. */
  open(name: string): boolean {
    if (!NAME.test(name) || !this.names().includes(name)) return false;
    this.file = join(this.dir, name);
    this.cutShort = false;   // read() finds out again
    this.remember();
    return true;
  }

  /** Every record, newest first, with the tournament name each one ended with (from `nameOf`). */
  list(nameOf: (file: string) => string): FileInfo[] {
    return this.names().reverse().map(f => {
      const m = NAME.exec(f)!;
      const d = m[1], t = m[2];
      return {
        file: f,
        name: nameOf(join(this.dir, f)),
        startedAt: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)} ${t.slice(0, 2)}:${t.slice(2, 4)}`,
        current: join(this.dir, f) === this.file,
        practice: !!headerOf(join(this.dir, f))?.practice,
      };
    });
  }
}

/** A record's first line, read without the rest. */
function headerOf(file: string): Partial<Header> | null {
  try {
    const fd = openSync(file, 'r');
    try {
      const buf = Buffer.alloc(1024);
      const n = readSync(fd, buf, 0, buf.length, 0);
      const first = buf.subarray(0, n).toString('utf8').split('\n')[0];
      const h = JSON.parse(first) as Partial<Header>;
      return h.t === 'record' ? h : null;
    } finally { closeSync(fd); }
  } catch { return null; }
}

/** The actions of another record, read only (never created or written). Null if there is no such record. */
export function readOther(dataDir: string, name: string): Action[] | null {
  const file = join(dataDir, 'tournaments', name);
  if (!NAME.test(name) || !existsSync(file)) return null;
  const actions: Action[] = [];
  for (const raw of readFileSync(file, 'utf8').split('\n')) {
    if (!raw.trim()) continue;
    try {
      const o = JSON.parse(raw) as Partial<Line>;
      if (o.a && typeof o.a === 'object') actions.push(o.a as Action);
    } catch { /* damaged line */ }
  }
  return actions;
}

/** The last tournament name written in a record, without replaying it: for the list of files. */
export function lastName(file: string): string {
  let name = '';
  try {
    for (const raw of readFileSync(file, 'utf8').split('\n')) {
      if (!raw.includes('"settings"')) continue;
      try {
        const o = JSON.parse(raw) as Line;
        if (o.a?.t === 'settings') name = o.a.settings.name;
      } catch { /* damaged line */ }
    }
  } catch { /* unreadable */ }
  return name;
}
