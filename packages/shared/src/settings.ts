// A tournament's settings: its shape (events, order, courts), its days, and every time the timetable
// uses. Nothing is fixed by the app: each tournament sets its own, and new ones start from the last.
import { checkSecondsOf } from './seconds.ts';

/** Which events the tournament holds. */
export type Events = 'K' | 'P' | 'KP';
/** With both events: poomsae first venue-wide, poomsae first on each court, or mixed. */
export type Order = 'poomsaeFirst' | 'courtByCourt' | 'parallel';
export type ResultEntry = 'court' | 'hq' | 'both';
/** The date a competitor's age is counted on. */
export type AgeBase = 'eventDay' | 'yearEnd';

/** One kyorugi bout, for the timetable's estimate. A category can override it. */
export interface BoutTime {
  rounds: number;
  roundSec: number;
  breakSec: number;
  /** Stoppages (protector faults, referee time, injuries) as a share of the fighting time. */
  slackPct: number;
  /** Bowing in and out, changing the next pair over. */
  changeSec: number;
}

export interface Day {
  id: string;
  /** YYYY-MM-DD, or '' while it is not known. */
  date: string;
  courts: number;
  /** 0: every court takes both events. N: courts 1..N are poomsae only, the rest kyorugi only. */
  poomsaeCourts: number;
  /** HH:MM */
  start: string;
  /** HH:MM the organiser hopes to finish by, or ''. Only a target: nothing is cut to meet it. */
  endTarget: string;
  /** HH:MM, or '' for no lunch break. */
  lunchStart: string;
  lunchMin: number;
}

export interface Settings {
  name: string;
  venue: string;
  events: Events;
  order: Order;
  bout: BoutTime;
  /** One poomsae competitor (or pair, or team): both poomsae, the scoring, and the change-over. */
  poomsaeSec: number;
  /** Least time between a competitor's bouts in the same event. */
  restMin: number;
  /** Between a competitor's poomsae and their kyorugi: changing and putting on protectors. */
  crossMin: number;
  /** Turning a court over from poomsae to kyorugi. */
  switchMin: number;
  /** At most this many categories in progress on one court at once. */
  cap: number;
  /** A third-place bout, which separates 3rd from 4th. Off: two bronzes. */
  thirdPlace: boolean;
  resultEntry: ResultEntry;
  /** Finals together on a main court, from a set time. */
  mainFinals: boolean;
  mainFinalsFrom: string;
  /** Competitors' names on the public page outside the venue. Venue screens always show them. */
  publicNames: boolean;
  ageBase: AgeBase;
  /** Competitors are called to the waiting area this many bouts ahead on their court. */
  callAhead: number;
  /** The waiting status shows this many bouts (or poomsae performers) ahead on each court. */
  waitAhead: number;
  /** HQ is told about a competitor not yet in this many bouts ahead (0: never). */
  alertAhead: number;
  /** Kyorugi competitors are weighed at reception. Off: reception only records who has come. */
  weighIn: boolean;
  /** How far over a category's upper limit a weight may be and still pass, in kg (0 to 5). */
  weighTolerance: number;
  /** The timetable keeps each club's bouts on other courts at once within its seconds (see seconds.ts). */
  seconds: boolean;
  /** Seconds per club (by club name); a club not here has one. */
  secondsOf: Record<string, number>;
}

export const MAX_COURTS = 8;
export const MAX_DAYS = 7;

export const DEFAULT_BOUT: BoutTime = { rounds: 3, roundSec: 120, breakSec: 60, slackPct: 30, changeSec: 90 };

export function defaultDay(id = 'd1'): Day {
  return { id, date: '', courts: 4, poomsaeCourts: 0, start: '09:00', endTarget: '', lunchStart: '', lunchMin: 45 };
}

export const DEFAULT_SETTINGS: Settings = {
  name: '',
  venue: '',
  events: 'KP',
  order: 'poomsaeFirst',
  bout: DEFAULT_BOUT,
  poomsaeSec: 180,
  restMin: 10,
  crossMin: 15,
  switchMin: 10,
  cap: 3,
  thirdPlace: false,
  resultEntry: 'both',
  mainFinals: false,
  mainFinalsFrom: '15:00',
  publicNames: false,
  ageBase: 'eventDay',
  callAhead: 5,
  waitAhead: 3,
  alertAhead: 2,
  weighIn: false,
  weighTolerance: 0,
  seconds: false,
  secondsOf: {},
};

/** The time one bout takes on the timetable, rounded up to the half minute. */
export function boutSeconds(b: BoutTime): number {
  const fighting = b.rounds * b.roundSec * (1 + b.slackPct / 100);
  const raw = fighting + Math.max(0, b.rounds - 1) * b.breakSec + b.changeSec;
  return Math.ceil(raw / 30) * 30;
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const isTime = (s: unknown): s is string => typeof s === 'string' && HHMM.test(s);
export const isDate = (s: unknown): s is string => typeof s === 'string' && DATE.test(s);
export const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

const int = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const oneOf = <T extends string>(v: unknown, xs: readonly T[]): v is T => typeof v === 'string' && (xs as readonly string[]).includes(v);

/** A problem with a setting: which field, and a code the screen turns into words. */
export interface Problem { field: string; code: 'required' | 'range' | 'format' | 'order' | 'duplicate' }

/** Everything wrong with these settings. Empty means they can be saved. */
export function checkSettings(s: Settings): Problem[] {
  const out: Problem[] = [];
  const p = (field: string, code: Problem['code']) => out.push({ field, code });
  if (typeof s.name !== 'string' || s.name.length > 120) p('name', 'range');
  if (typeof s.venue !== 'string' || s.venue.length > 120) p('venue', 'range');
  if (!oneOf(s.events, ['K', 'P', 'KP'] as const)) p('events', 'format');
  if (!oneOf(s.order, ['poomsaeFirst', 'courtByCourt', 'parallel'] as const)) p('order', 'format');
  out.push(...checkBout(s.bout).map(f => ({ field: `bout${f ? '.' + f : ''}`, code: f ? 'range' as const : 'format' as const })));
  if (!int(s.poomsaeSec, 30, 1200)) p('poomsaeSec', 'range');
  if (!int(s.restMin, 0, 120)) p('restMin', 'range');
  if (!int(s.crossMin, 0, 120)) p('crossMin', 'range');
  if (!int(s.switchMin, 0, 120)) p('switchMin', 'range');
  if (!int(s.cap, 1, 10)) p('cap', 'range');
  if (typeof s.thirdPlace !== 'boolean') p('thirdPlace', 'format');
  if (!oneOf(s.resultEntry, ['court', 'hq', 'both'] as const)) p('resultEntry', 'format');
  if (typeof s.mainFinals !== 'boolean') p('mainFinals', 'format');
  if (!isTime(s.mainFinalsFrom)) p('mainFinalsFrom', 'format');
  if (typeof s.publicNames !== 'boolean') p('publicNames', 'format');
  if (!oneOf(s.ageBase, ['eventDay', 'yearEnd'] as const)) p('ageBase', 'format');
  if (!int(s.callAhead, 1, 20)) p('callAhead', 'range');
  if (!int(s.waitAhead, 1, 10)) p('waitAhead', 'range');
  if (!int(s.alertAhead, 0, 20)) p('alertAhead', 'range');
  if (typeof s.weighIn !== 'boolean') p('weighIn', 'format');
  if (typeof s.seconds !== 'boolean') p('seconds', 'format');
  { const why = checkSecondsOf(s.secondsOf); if (why) p('secondsOf', why === 'range' ? 'range' : 'format'); }
  if (typeof s.weighTolerance !== 'number' || !(s.weighTolerance >= 0 && s.weighTolerance <= 5) || Math.abs(Math.round(s.weighTolerance * 10) - s.weighTolerance * 10) > 1e-9) p('weighTolerance', 'range');
  return out;
}

/** The fields of a bout time that are out of range ('' when it is not a bout time at all). */
export function checkBout(b: BoutTime): string[] {
  if (!b || typeof b !== 'object') return [''];
  const out: string[] = [];
  if (!int(b.rounds, 1, 5)) out.push('rounds');
  if (!int(b.roundSec, 30, 600)) out.push('roundSec');
  if (!int(b.breakSec, 0, 300)) out.push('breakSec');
  if (!int(b.slackPct, 0, 200)) out.push('slackPct');
  if (!int(b.changeSec, 0, 600)) out.push('changeSec');
  return out;
}

/** Everything wrong with the days. Fields are named `days.<index>.<field>`. */
export function checkDays(days: Day[], events: Events): Problem[] {
  const out: Problem[] = [];
  const p = (field: string, code: Problem['code']) => out.push({ field, code });
  if (!Array.isArray(days) || days.length < 1 || days.length > MAX_DAYS) { p('days', 'range'); return out; }
  const ids = new Set<string>();
  days.forEach((d, i) => {
    const f = (x: string) => `days.${i}.${x}`;
    if (typeof d.id !== 'string' || !d.id || ids.has(d.id)) p(f('id'), 'duplicate');
    ids.add(d.id);
    if (d.date !== '' && !isDate(d.date)) p(f('date'), 'format');
    if (!int(d.courts, 1, MAX_COURTS)) p(f('courts'), 'range');
    // A fixed split needs at least one court of each kind.
    if (!int(d.poomsaeCourts, 0, MAX_COURTS) || (d.poomsaeCourts > 0 && (events !== 'KP' || d.poomsaeCourts >= d.courts))) p(f('poomsaeCourts'), 'range');
    if (!isTime(d.start)) p(f('start'), 'format');
    if (d.endTarget !== '' && (!isTime(d.endTarget) || (isTime(d.start) && minutesOf(d.endTarget) <= minutesOf(d.start)))) p(f('endTarget'), 'order');
    if (d.lunchStart !== '' && !isTime(d.lunchStart)) p(f('lunchStart'), 'format');
    if (!int(d.lunchMin, 0, 180)) p(f('lunchMin'), 'range');
  });
  // Dates, when given, go forward.
  const dated = days.map(d => d.date).filter(Boolean);
  for (let i = 1; i < dated.length; i++) if (dated[i] <= dated[i - 1]) { p('days', 'order'); break; }
  return out;
}
