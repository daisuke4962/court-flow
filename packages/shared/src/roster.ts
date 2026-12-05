// Who does what on the day: the organiser writes each helper against a role (HQ, a court, the waiting
// area, reception, awards, or anything else), with what they do there and when. Nothing is worked out
// for them; the list is printed, and each role's card names its people.
import { isTime } from './settings.ts';
import type { State } from './state.ts';

export type DutyRole = 'hq' | 'court' | 'waiting' | 'reception' | 'awards' | 'other';
export const DUTY_ROLES: readonly DutyRole[] = ['hq', 'court', 'waiting', 'reception', 'awards', 'other'];

export interface Duty {
  id: string;
  /** The day, or '' for every day. */
  dayId: string;
  role: DutyRole;
  /** For a court: 1 to 8. Otherwise 0. */
  court: number;
  /** What they do there, in words ("記録", "タイマー", "設営", "駐車場"). */
  task: string;
  name: string;
  /** HH:MM, or '' (all day). */
  from: string;
  to: string;
  note: string;
}

export const MAX_DUTIES = 300;
export const DUTY_NAME_MAX = 40;
export const DUTY_NOTE_MAX = 100;

const str = (v: unknown, max: number) => typeof v === 'string' && v.length <= max;

export function checkRoster(s: State, duties: Duty[]): string | null {
  if (!Array.isArray(duties) || duties.length > MAX_DUTIES) return 'tooMany';
  const ids = new Set<string>();
  for (const d of duties) {
    if (!d || typeof d.id !== 'string' || !d.id || d.id.length > 40 || ids.has(d.id)) return 'format';
    ids.add(d.id);
    if (d.dayId !== '' && !s.days.some(x => x.id === d.dayId)) return 'day';
    if (!DUTY_ROLES.includes(d.role)) return 'role';
    if (!Number.isInteger(d.court) || (d.role === 'court' ? d.court < 1 || d.court > 8 : d.court !== 0)) return 'court';
    if (!str(d.name, DUTY_NAME_MAX) || !d.name.trim() || !str(d.task, DUTY_NAME_MAX) || !str(d.note, DUTY_NOTE_MAX)) return 'text';
    if ((d.from !== '' && !isTime(d.from)) || (d.to !== '' && !isTime(d.to)) || (d.from && d.to && d.to <= d.from)) return 'time';
  }
  return null;
}

export const tidyDuty = (d: Duty): Duty => ({
  id: d.id, dayId: d.dayId, role: d.role, court: d.court, task: d.task.trim(), name: d.name.trim(), from: d.from, to: d.to, note: d.note.trim(),
});

/** The order a printed list takes: HQ, the courts in order, the waiting area, reception, awards, the rest. */
export const dutyOrder = (a: Duty, b: Duty) =>
  DUTY_ROLES.indexOf(a.role) - DUTY_ROLES.indexOf(b.role) || a.court - b.court || (a.from || '00:00').localeCompare(b.from || '00:00');

/** The people on a role (a court's, when `court` is given) on a day: those for that day or every day. */
export const onDuty = (roster: Duty[], role: DutyRole, dayId: string | null, court = 0) =>
  roster.filter(d => d.role === role && (role !== 'court' || d.court === court) && (dayId === null || d.dayId === '' || d.dayId === dayId));
