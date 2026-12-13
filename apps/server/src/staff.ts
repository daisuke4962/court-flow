import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  boutKey, dayTimetable, desksOfRows, receptionRows,
  type Action, type DeviceChange, type StaffDevice, type StaffRole, type State,
} from '@court-flow/shared';

type Slot = { invite: string; role: StaffRole; digest: string | null };
const issue = (role: StaffRole): Slot => ({ invite: randomBytes(24).toString('base64url'), role, digest: null });
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export const deviceId = (slot: Slot) => hash(slot.invite).slice(0, 12);
const roleId = (r: StaffRole) => r.kind === 'court' ? 'c' + r.court : r.kind === 'reception' ? 'r' + r.desk : r.kind;

function roles(s: State): StaffRole[] {
  const courts = Math.max(1, ...s.days.map(d => d.courts));
  const desks = Math.max(1, ...s.days.map(d => s.desks[d.id]?.count ?? 1));
  return [
    ...Array.from({ length: courts }, (_, court): StaffRole => ({ kind: 'court', court })),
    { kind: 'waiting' },
    ...Array.from({ length: desks }, (_, i): StaffRole => ({ kind: 'reception', desk: i + 1 })),
    { kind: 'awards' },
  ];
}

/** A separate sidecar for each local record, outside tournament backups and practice copies.
 * Every mutation is synchronous and published only after the file has been replaced. */
export class StaffAccess {
  private path: string;
  private slots: Slot[];
  private layout = '';

  constructor(dir: string, record: string) {
    this.path = join(dir, record + '.staff.json');
    this.slots = existsSync(this.path) ? JSON.parse(readFileSync(this.path, 'utf8')) : [];
    if (!Array.isArray(this.slots) || this.slots.some(x => !x?.role || !/^[\w-]{32}$/.test(x.invite)
      || !(x.digest === null || /^[a-f0-9]{64}$/.test(x.digest)))) throw new Error('Invalid staff record');
  }

  private save(next: Slot[]) {
    writeFileSync(this.path + '.tmp', JSON.stringify(next), { mode: 0o600 });
    renameSync(this.path + '.tmp', this.path);
    this.slots = next;
  }

  sync(s: State) {
    const active = roles(s);
    const layout = active.map(roleId).join(',');
    if (layout === this.layout) return;
    const next = active.flatMap(role => {
      const existing = this.slots.filter(x => roleId(x.role) === roleId(role));
      return existing.length ? existing.map(x => ({ ...x, role })) : [issue(role)];
    });
    if (JSON.stringify(next) !== JSON.stringify(this.slots)) this.save(next);
    this.layout = layout;
  }

  has(invite: string) {
    return this.slots.some(x => x.invite === invite && x.digest !== null);
  }

  devices(): StaffDevice[] {
    return this.slots.map(x => ({ device: deviceId(x), invite: x.invite, role: x.role, paired: x.digest !== null }));
  }

  change(change: DeviceChange): boolean {
    if (change.op === 'reset') {
      this.save(this.slots.map(x => issue(x.role)));
      return true;
    }
    const slot = this.slots.find(x => x.invite === change.invite);
    if (!slot) return false;
    const same = this.slots.filter(x => roleId(slot.role) === roleId(x.role));
    if (change.op === 'replace') this.save(this.slots.map(x => x === slot ? issue(x.role) : x));
    else if (change.op === 'add') {
      this.save(this.slots.flatMap(x => x === same.at(-1) ? [x, issue(slot.role)] : [x]));
    } else if (change.op === 'remove' && same.length > 1) this.save(this.slots.filter(x => x !== slot));
    else return false;
    return true;
  }

  /** The first browser binds the invitation. Retrying with the same secret is idempotent. */
  authenticate(token: string | undefined, pair = false): Slot | undefined {
    if (!token || !/^[\w-]{32}\.[a-f0-9]{64}$/.test(token)) return;
    const slot = this.slots.find(x => x.invite === token.slice(0, 32));
    if (!slot) return;
    const digest = hash(token);
    if (slot.digest === digest) return slot;
    if (!pair || slot.digest !== null) return;
    const bound = { ...slot, digest };
    this.save(this.slots.map(x => x === slot ? bound : x));
    return bound;
  }
}

/** Match the actual scheduled bout (including a final moved to another court).
 * The caller never gets to choose its own role, desk, court or call owner. */
export function permitted(s: State, role: StaffRole, device: string, a: Action): boolean {
  switch (a.t) {
    case 'call':
      return a.call?.from === (role.kind === 'court' ? 'c' + (role.court + 1) : role.kind);
    case 'callState':
      return a.state === 'done' && typeof a.id === 'string' && a.id.startsWith(device + '.')
        && s.calls.some(c => c.id === a.id);
    case 'awarded': return role.kind === 'awards';
    case 'checkin': {
      if (role.kind !== 'reception' || a.allow !== undefined || !s.days.some(d => d.id === a.dayId)) return false;
      const rows = receptionRows(s, a.dayId);
      return desksOfRows(s, a.dayId, rows).get(a.athleteId) === role.desk;
    }
    case 'arrived':
    case 'result':
    case 'resultRemoved':
    case 'score': {
      if (role.kind === 'waiting') return a.t === 'arrived';
      if (role.kind !== 'court' || (a.t !== 'arrived' && s.settings.resultEntry === 'hq')) return false;
      const cat = s.categories.find(c => c.id === a.categoryId);
      if (!cat) return false;
      const tt = dayTimetable(s, cat.dayId || s.days[0].id);
      return !!tt?.bouts.some(b => b.court === role.court && b.catId === a.categoryId &&
        (a.t === 'score' ? b.label.kind === 'score' : boutKey(tt.M.tasks[b.task]) === a.bout));
    }
    default: return false;
  }
}
