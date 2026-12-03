// A second copy of the record in a folder the organiser picks (a USB stick, another drive), made a few
// seconds after each change. If the PC or its disk dies, the tournament goes on from the copy on another
// PC: install the app, take the copy in from 大会の記録, open it.
//
// The copy is written beside the target and renamed over it, so a stick pulled out mid-copy leaves the
// previous copy whole. A failed copy is tried again on the next change, and every half minute until then.
import { existsSync, readdirSync, readFileSync, statfsSync, writeFileSync } from 'node:fs';
import { copyFile, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join, parse, resolve } from 'node:path';
import type { BackupDrive, BackupReply } from '@court-flow/shared';

const WAIT_MS = 3000;
const RETRY_MS = 30000;

export class Backup {
  private dir = '';
  private timer: ReturnType<typeof setTimeout> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private again = false;
  private at: string | null = null;
  private file: string | null = null;
  private error: string | null = null;

  /**
   * `config` keeps the chosen folder across restarts; `current` is the record being written now;
   * `own` is the records' own folder, which a backup must not be.
   */
  /** When true, nothing is copied (a practice copy is open). */
  skip: () => boolean = () => false;
  private config: string;
  private current: () => string;
  private own: string;

  constructor(config: string, current: () => string, own: string) {
    this.config = config;
    this.current = current;
    this.own = own;
    try { this.dir = String(JSON.parse(readFileSync(config, 'utf8')).dir ?? ''); } catch { /* none yet */ }
  }

  status(): BackupReply {
    const pending = !!this.timer && !this.error;
    return {
      dir: this.dir,
      state: !this.dir ? 'off' : this.error ? 'error' : pending || this.running ? 'pending' : this.at ? 'ok' : 'pending',
      at: this.at, file: this.file, error: this.error,
    };
  }

  /** Chooses the folder (or '' for none), checks that it can be written, and copies at once. */
  async setDir(dir: string): Promise<BackupReply | 'bad' | 'own' | 'unwritable'> {
    dir = dir.trim();
    if (dir && !/^[a-zA-Z]:[\\/]|^\\\\|^\//.test(dir)) return 'bad';
    if (dir && resolve(dir).toLowerCase() === resolve(this.own).toLowerCase()) return 'own';
    if (dir) {
      try {
        await mkdir(dir, { recursive: true });
        const probe = join(dir, '.court-flow-probe');
        await writeFile(probe, 'ok');
        await rm(probe, { force: true });
      } catch {
        return 'unwritable';
      }
    }
    this.dir = dir;
    this.at = this.file = this.error = null;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.retry) { clearTimeout(this.retry); this.retry = null; }
    try { writeFileSync(this.config, JSON.stringify({ dir })); } catch (e) { console.error('backup: could not save the folder', e); }
    if (dir) await this.run();
    return this.status();
  }

  /** After a change (or a switch to another record): copy a few seconds later, once things settle. */
  changed() {
    if (!this.dir) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; void this.run(); }, WAIT_MS);
    this.timer.unref();
  }

  /** Copies the record now. */
  async run(): Promise<void> {
    if (!this.dir || this.skip()) return;
    if (this.running) { this.again = true; return; }
    this.running = true;
    const src = this.current();
    const name = basename(src);
    const target = join(this.dir, name);
    try {
      await mkdir(this.dir, { recursive: true });
      await copyFile(src, target + '.tmp');
      await rename(target + '.tmp', target);
      this.at = new Date().toISOString();
      this.file = name;
      this.error = null;
      if (this.retry) { clearTimeout(this.retry); this.retry = null; }
    } catch (e) {
      this.error = (e as NodeJS.ErrnoException).code ?? 'failed';
      console.warn(`backup: could not copy ${name} to ${this.dir}: ${this.error}`);
      if (!this.retry) {
        this.retry = setTimeout(() => { this.retry = null; void this.run(); }, RETRY_MS);
        this.retry.unref();
      }
    } finally {
      this.running = false;
    }
    if (this.again) { this.again = false; await this.run(); }
  }
}

/** The drives of this PC with their free space, to choose where the copy goes. Windows only. */
export function drives(dataDir: string): BackupDrive[] {
  if (process.platform !== 'win32') return [];
  const home = parse(resolve(dataDir)).root.slice(0, 2).toUpperCase();
  const out: BackupDrive[] = [];
  for (let c = 67; c <= 90; c++) {   // C to Z
    const root = `${String.fromCharCode(c)}:\\`;
    try {
      if (!existsSync(root)) continue;
      readdirSync(root);   // an empty card reader slot exists but cannot be read
      const s = statfsSync(root);
      out.push({ root, free: s.bavail * s.bsize, total: s.blocks * s.bsize, system: root.slice(0, 2) === home });
    } catch { /* not ready */ }
  }
  return out;
}
