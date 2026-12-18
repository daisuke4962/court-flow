// The record of accidents and injuries on the day: who, when, where, what happened and what was done,
// as an insurance claim or the association's report asks for it afterwards. HQ writes it (often from a
// staff device's "injury" call); it never leaves HQ: staff devices, screens and phones are not sent it.
import type { State } from './state.ts';

export type Step = 'firstAid' | 'medical' | 'ambulance' | 'family' | 'continued' | 'stopped';
export const STEPS: readonly Step[] = ['firstAid', 'medical', 'ambulance', 'family', 'continued', 'stopped'];

/** The doctor's decision: not yet, may carry on, or doctor stop (no more bouts or performances). */
export type Decision = 'pending' | 'continue' | 'stop';
export const DECISIONS: readonly Decision[] = ['pending', 'continue', 'stop'];

/**
 * What the doctor found and decided, as HQ heard it. The doctor writes and signs the printed sheet; that
 * paper is the original, this is HQ's record of it. Times are seconds from midnight on the record's day,
 * or -1 while not written.
 */
export interface DoctorCheck {
  decision: Decision;
  /** Advised to see a hospital or clinic. */
  referred: boolean;
  name: string;
  examAt: number;
  decidedAt: number;
  /** A short note; the full findings are on the signed sheet. */
  findings: string;
  /** The signed sheet is back with HQ. */
  sheetBack: boolean;
  /** Entries HQ marked "withdraws from the next bout": they already have results, so they leave by WDR. */
  stopMarks: string[];
}

/** The bout (or poomsae group) it happened in, with its words as they were then. */
export interface IncidentBout { catId: string; key: string; text: string }

export interface Incident {
  id: string;
  /** The record's number, counted through the tournament: given when it is first saved. */
  no?: number;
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
  bout?: IncidentBout;
  /** Only when a doctor saw them. */
  doctor?: DoctorCheck;
}

export const blankDoctor = (): DoctorCheck => ({ decision: 'pending', referred: false, name: '', examAt: -1, decidedAt: -1, findings: '', sheetBack: false, stopMarks: [] });
export const MAX_STOP_MARKS = 20;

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
  if (x.no !== undefined && (!Number.isInteger(x.no) || x.no < 1 || x.no > 100000)) return 'format';
  const b = x.bout;
  if (b !== undefined && (!b || !str(b.catId, 40) || !b.catId || !str(b.key, 80) || !b.key || !str(b.text, 120))) return 'bout';
  const d = x.doctor;
  if (d !== undefined) {
    if (!d || !DECISIONS.includes(d.decision) || typeof d.referred !== 'boolean' || typeof d.sheetBack !== 'boolean') return 'doctor';
    if (!str(d.name, INCIDENT_NAME_MAX) || !str(d.findings, INCIDENT_TEXT_MAX)) return 'doctor';
    const time = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= -1 && v < 86400;
    if (!time(d.examAt) || !time(d.decidedAt)) return 'doctorTime';
    if (d.examAt >= 0 && d.decidedAt >= 0 && d.decidedAt < d.examAt) return 'doctorTime';
    if (!Array.isArray(d.stopMarks) || d.stopMarks.length > MAX_STOP_MARKS || d.stopMarks.some(id => !str(id, 40) || !id)
      || new Set(d.stopMarks).size !== d.stopMarks.length) return 'doctor';
  }
  if (!s.incidents.some(y => y.id === x.id) && s.incidents.length >= MAX_INCIDENTS) return 'tooMany';
  return null;
}

/** As kept: words trimmed, steps in their usual order. */
export const tidyIncident = (x: Incident): Incident => ({
  id: x.id, dayId: x.dayId, at: x.at, athleteId: x.athleteId, name: x.name.trim(), where: x.where,
  place: x.where === 'other' ? x.place.trim() : '', what: x.what.trim(), steps: STEPS.filter(st => x.steps.includes(st)),
  note: x.note.trim(), by: x.by.trim(), ...(x.callId ? { callId: x.callId } : {}),
  ...(x.no ? { no: x.no } : {}),
  ...(x.bout ? { bout: { catId: x.bout.catId, key: x.bout.key, text: x.bout.text.trim() } } : {}),
  ...(x.doctor ? { doctor: { ...x.doctor, name: x.doctor.name.trim(), findings: x.doctor.findings.trim(), stopMarks: x.doctor.decision === 'stop' ? x.doctor.stopMarks : [] } } : {}),
});

/** The next record number: one more than the highest so far. */
export const nextIncidentNo = (xs: Incident[]) => xs.reduce((m, x) => Math.max(m, x.no ?? 0), 0) + 1;
