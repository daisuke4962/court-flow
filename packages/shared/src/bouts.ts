// Bout numbers and the day's bouts as people read them: "2-15" is the 15th bout on court 2, counted in
// the order the bouts are expected to start. Competitors are called by court and bout number, and find
// their bouts by it, so the numbers come with every printed timetable and bracket.
import { buildModel, decode, toOrders, type BoutLabel, type Feed, type Model, type Schedule } from './schedule.ts';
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

/** Numbers the bouts of a schedule, court by court in order of start. `byTask[i]` is task i's bout. */
export function numberBouts(M: Model, sch: Schedule): { bouts: Bout[]; byTask: (Bout | undefined)[] } {
  const ids = M.tasks.map(t => t.id).filter(i => sch.start[i] >= 0);
  ids.sort((a, b) => sch.court[a] - sch.court[b] || sch.start[a] - sch.start[b] || a - b);
  const count = M.courts.map(() => 0);
  const byTask: (Bout | undefined)[] = new Array(M.tasks.length);
  const bouts = ids.map(i => {
    const t = M.tasks[i];
    const b: Bout = { task: i, div: t.div, catId: M.divisions[t.div].catId, court: sch.court[i], no: ++count[sch.court[i]], start: sch.start[i], end: sch.end[i], label: t.label, feeds: t.feeds };
    byTask[i] = b;
    return b;
  });
  return { bouts, byTask };
}

export interface DayTimetable { M: Model; sch: Schedule; bouts: Bout[]; byTask: (Bout | undefined)[] }

/** The timetable of a day from its plan, with bout numbers; null when the day has no plan yet. */
export function dayTimetable(s: State, dayId: string): DayTimetable | null {
  const plan = s.plans[dayId];
  if (!plan) return null;
  const M = buildModel(s, dayId);
  const sch = decode(M, toOrders(M, plan.courts));
  return { M, sch, ...numberBouts(M, sch) };
}

/** The first bout an entry is expected in on a day (a bye's first bout is in round two), or undefined. */
export function firstBout(tt: DayTimetable, entryId: string): Bout | undefined {
  let best: Bout | undefined;
  for (const b of tt.bouts) {
    if (b.feeds.some(f => f.k === 'entry' && f.id === entryId) && (!best || b.start < best.start)) best = b;
  }
  return best;
}
