// The time of day the pages work with: the computer's clock, or, for a rehearsal, the time given as
// `?now=10:30` in the address (the clock then runs on from there). Results are stamped with it, and a day
// in progress is planned from it.
import { useEffect, useState } from 'react';
import type { Day, State } from '@court-flow/shared';

const loaded = Date.now();
const given = (() => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(new URLSearchParams(location.search).get('now') ?? '');
  return m ? +m[1] * 3600 + +m[2] * 60 : null;
})();

/** Whether the clock is a rehearsal one (from the address). */
export const rehearsal = given !== null;

/** Seconds the server's clock is ahead of this device's (staff devices set it from each reply). */
let offset = 0;
/** Clocks on the page, told when the offset moves (the first reply, a practice copy opened or left). */
const listeners = new Set<() => void>();
function setOffset(v: number) {
  const moved = Math.abs(v - offset) > 1;
  offset = v;
  // After the current render: the host page sets it while rendering.
  if (moved) queueMicrotask(() => { for (const f of listeners) f(); });
}

const localSec = () => { const d = new Date(); return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds(); };

/** Sets the clock by the server's time of day, so results from every device are stamped alike. */
export function setServerNow(sec: number) {
  if (Number.isFinite(sec)) setOffset(sec - localSec());
}

/** On the organiser's PC: while a practice copy is open, its clock (seconds ahead of the real one). */
export function setPracticeOffset(sec: number) { setOffset(sec); }

/** Seconds from midnight, now. */
export function nowSec(): number {
  if (given !== null) return given + Math.floor((Date.now() - loaded) / 1000);
  return (localSec() + offset + 86400) % 86400;
}

/** Today as "2026-12-03". */
export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The time now, kept current every `stepMs`. */
export function useClock(stepMs = 30000): number {
  const [t, setT] = useState(nowSec);
  useEffect(() => {
    const tick = () => setT(nowSec());
    const id = setInterval(tick, stepMs);
    listeners.add(tick);
    return () => { clearInterval(id); listeners.delete(tick); };
  }, [stepMs]);
  return t;
}

/** The day being run: today's by date, else the last one with results in, else the first. */
export function runningDay(s: State): Day {
  const byDate = s.days.find(d => d.date && d.date === today());
  if (byDate) return byDate;
  const first = s.days[0]?.id;
  const withResults = s.days.filter(d => s.categories.some(c => (c.dayId || first) === d.id && (s.results[c.id] || s.scores[c.id])));
  return withResults[withResults.length - 1] ?? s.days[0];
}

/**
 * Whether a day is under way: it is today, or results have come in for it (a rehearsal, or a date left
 * empty). Then its times are worked out from now.
 */
export function dayUnderWay(s: State, day: Day): boolean {
  if (rehearsal || (day.date && day.date === today())) return true;
  const first = s.days[0]?.id;
  return s.categories.some(c => (c.dayId || first) === day.id && (s.results[c.id] || s.scores[c.id]));
}
