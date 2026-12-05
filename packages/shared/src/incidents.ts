// The record of accidents and injuries on the day: who, when, where, what happened and what was done,
// as an insurance claim or the association's report asks for it afterwards. HQ writes it (often from a
// staff device's "injury" call); it never leaves HQ: staff devices, screens and phones are not sent it.
import type { State } from './state.ts';

export type Step = 'firstAid' | 'medical' | 'ambulance' | 'family' | 'continued' | 'stopped';
export const STEPS: readonly Step[] = ['firstAid', 'medical', 'ambulance', 'family', 'continued', 'stopped'];

export interface Incident {
  id: string;
  dayId: string;
  /** When it happened, seconds from midnight on that day. */
  at: number;
  /** The competitor, when it was one ('' for anyone else: a spectator, a referee). */
  athleteId: string;
  /** Who, in words (a competitor's name is kept too, as it was then). */
  name: string;
  /** Where: a court ("c1" to "c8"), "waiting", "reception", "awards", or "other" (then `place`). */
  where: string;
  place: string;
  /** What happened, and to what (the left knee, a nosebleed...). */
  what: string;
  steps: Step[];
  /** Anything else: the hospital, who was told, how it ended. */
  note: string;
  /** Who wrote it. */
  by: string;
  /** The call from a staff device it came from, if any. */
  callId?: string;
}

export const MAX_INCIDENTS = 500;
export const INCIDENT_TEXT_MAX = 300;
export const INCIDENT_NAME_MAX = 60;

const WHERE = /^(c[1-8]|waiting|reception|awards|other)$/;
const str = (v: unknown, max: number) => typeof v === 'string' && v.length <= max;

export function checkIncident(s: State, x: Incident): string | null {
  if (!x || typeof x.id !== 'string' || !x.id || x.id.length > 40) return 'format';
  if (!s.days.some(d => d.id === x.dayId)) return 'day';
  if (typeof x.at !== 'number' || !Number.isInteger(x.at) || x.at < 0 || x.at >= 86400) return 'at';
  if (typeof x.athleteId !== 'string' || (x.athleteId && !s.athletes.some(a => a.id === x.athleteId))) return 'athlete';
  if (!str(x.name, INCIDENT_NAME_MAX) || !x.name.trim()) return 'name';
  if (typeof x.where !== 'string' || !WHERE.test(x.where) || !str(x.place, INCIDENT_NAME_MAX)) return 'where';
  if (!str(x.what, INCIDENT_TEXT_MAX) || !x.what.trim()) return 'what';
  if (!Array.isArray(x.steps) || x.steps.some(st => !STEPS.includes(st)) || new Set(x.steps).size !== x.steps.length) return 'steps';
  if (!str(x.note, INCIDENT_TEXT_MAX) || !str(x.by, INCIDENT_NAME_MAX)) return 'note';
  if (x.callId !== undefined && !str(x.callId, 40)) return 'format';
  if (!s.incidents.some(y => y.id === x.id) && s.incidents.length >= MAX_INCIDENTS) return 'tooMany';
  return null;
}

/** As kept: words trimmed, steps in their usual order. */
export const tidyIncident = (x: Incident): Incident => ({
  id: x.id, dayId: x.dayId, at: x.at, athleteId: x.athleteId, name: x.name.trim(), where: x.where,
  place: x.where === 'other' ? x.place.trim() : '', what: x.what.trim(), steps: STEPS.filter(st => x.steps.includes(st)),
  note: x.note.trim(), by: x.by.trim(), ...(x.callId ? { callId: x.callId } : {}),
});
