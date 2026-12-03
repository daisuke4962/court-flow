// Bout numbers and the day's bouts as people read them: "2-15" is the 15th bout on court 2, counted in
// the order the bouts are expected to start. Competitors are called by court and bout number, and find
// their bouts by it, so the numbers come with every printed timetable and bracket.
//
// Once a day is published its numbers stay: a bout keeps its number while it stays on that court (or once
// it has been fought), even if the order changes. A bout that moves to another court, or is new, takes
// the next number there.
import { boutKey, buildModel, decode, toOrders, type BoutLabel, type Feed, type Model, type Schedule } from './schedule.ts';
import type { State } from './state.ts';

export interface Bout {
  task: number;
  div: number;
  catId: string;
  /** Court (from 0) and number on it (from 1). */
  court: number;
  no: number;
  start: number;
  end: number;
  label: BoutLabel;
  feeds: Feed[];
}

/** "2-15": court 2, bout 15. */
export const boutNo = (b: Pick<Bout, 'court' | 'no'>) => `${b.court + 1}-${b.no}`;

/** A bout's name in the day: "<category id>|<bout name>". */
export const dayKey = (M: Model, task: number) => `${M.divisions[M.tasks[task].div].catId}|${boutKey(M.tasks[task])}`;

/**
 * Numbers the bouts of a schedule, court by court in order of start. `keep` holds numbers already given
 * (the published ones): see the top of this file. `bouts` is in order of court, then start.
 */
export function numberBouts(M: Model, sch: Schedule, keep?: Record<string, [number, number]>): { bouts: Bout[]; byTask: (Bout | undefined)[] } {
  const ids = M.tasks.map(t => t.id).filter(i => sch.start[i] >= 0);
  ids.sort((a, b) => sch.court[a] - sch.court[b] || sch.start[a] - sch.start[b] || a - b);
  const given = new Map<number, [number, number]>();
  const top = M.courts.map(() => 0);
  if (keep) for (const i of ids) {
    const k = keep[dayKey(M, i)];
    if (k && k[0] >= 0 && k[0] < M.courts.length && (k[0] === sch.court[i] || M.done[i] >= 0)) { given.set(i, k); top[k[0]] = Math.max(top[k[0]], k[1]); }
  }
  // Numbers kept: no two bouts with one (the first in start order keeps it).
  const taken = new Set<string>();
  for (const i of ids) { const k = given.get(i); if (k && !taken.has(`${k[0]}-${k[1]}`)) taken.add(`${k[0]}-${k[1]}`); else given.delete(i); }
  const byTask: (Bout | undefined)[] = new Array(M.tasks.length);
  const bouts = ids.map(i => {
    const t = M.tasks[i];
    const [court, no] = given.get(i) ?? [sch.court[i], ++top[sch.court[i]]];
    const b: Bout = { task: i, div: t.div, catId: M.divisions[t.div].catId, court, no, start: sch.start[i], end: sch.end[i], label: t.label, feeds: t.feeds };
    byTask[i] = b;
    return b;
  });
  bouts.sort((a, b) => a.court - b.court || a.start - b.start || a.no - b.no);
  return { bouts, byTask };
}

/** The numbers to publish with a timetable: every bout's court and number. */
export function boutNumbers(M: Model, byTask: (Bout | undefined)[]): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  byTask.forEach((b, i) => { if (b) out[dayKey(M, i)] = [b.court, b.no]; });
  return out;
}

export interface DayTimetable { M: Model; sch: Schedule; bouts: Bout[]; byTask: (Bout | undefined)[] }

/** The numbers a day keeps: those of its publication, unless withdrawn. */
export const keptNumbers = (s: State, dayId: string) => {
  const p = s.published[dayId];
  return p && !p.off ? p.nos : undefined;
};

/**
 * The timetable of a day from its plan, with bout numbers; null when the day has no plan yet. Bouts with
 * a result are where and when they ended; with `now`, the rest are expected from then on (buildModel).
 */
export function dayTimetable(s: State, dayId: string, now?: number): DayTimetable | null {
  const plan = s.plans[dayId];
  if (!plan) return null;
  const M = buildModel(s, dayId, now === undefined ? undefined : { now });
  const sch = decode(M, toOrders(M, plan.courts));
  return { M, sch, ...numberBouts(M, sch, keptNumbers(s, dayId)) };
}

/** The first bout an entry is expected in on a day (a bye's first bout is in round two), or undefined. */
export function firstBout(tt: DayTimetable, entryId: string): Bout | undefined {
  let best: Bout | undefined;
  for (const b of tt.bouts) {
    if (b.feeds.some(f => f.k === 'entry' && f.id === entryId) && (!best || b.start < best.start)) best = b;
  }
  return best;
}
