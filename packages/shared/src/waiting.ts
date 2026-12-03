// Who is waiting for what: each court's bouts to come in order (a poomsae group one performer at a time),
// and whether each competitor in them has come to the waiting area. Used for the call list at reception,
// the waiting status on court and at HQ, and HQ's alerts for competitors not there yet.
import type { Bout, DayTimetable } from './bouts.ts';
import { boutKey } from './schedule.ts';
import type { State } from './state.ts';

/**
 * here: has come to the waiting area. elsewhere: in the bout going on now on another court. missing: not
 * come yet. tbd: the side is not known yet (the winner of a bout still to be fought).
 */
export type Readiness = 'here' | 'elsewhere' | 'missing' | 'tbd';

export interface WaitItem {
  court: number;
  /** Place in the court's queue: 0 is the bout on now (or next up), 1 the one after, … */
  ahead: number;
  bout: Bout;
  catId: string;
  /** The bout's name in its category. */
  key: string;
  /** Kyorugi: upper (blue) and lower (red) side. Poomsae by score: the one performer. */
  sides: (string | null)[];
  ready: Readiness[];
  /** Expected start: the bout's, or for a performer in a group, the group's plus those before. */
  start: number;
}

/** The entries of a poomsae group in the order they perform. */
export function performers(s: State, catId: string): string[] {
  const out = new Set(s.entries.filter(e => !e.withdrawn).map(e => e.id));
  return (s.draws[catId]?.slots ?? []).filter((id): id is string => !!id && out.has(id) && s.assigned[id] === catId);
}

/**
 * Each court's next `n` items still to come, in order of start (index = court). A bout counts as come once
 * it has a result, a performer once their score is in.
 */
export function courtQueues(s: State, tt: DayTimetable, n: number): WaitItem[][] {
  const { M } = tt;
  const queues: WaitItem[][] = M.courts.map(() => []);
  // Sides of bouts as far as results tell (the winner of a fought bout goes on).
  const sidesOf = new Map<number, (string | null)[]>();
  const known = (task: number): (string | null)[] => {
    const hit = sidesOf.get(task);
    if (hit) return hit;
    const t = M.tasks[task];
    const catId = M.divisions[t.div].catId;
    const res = s.results[catId] ?? {};
    const side = (f: (typeof t.feeds)[number]): string | null => {
      if (f.k === 'entry') return f.id;
      if (f.k === 'tbd') return null;
      const r = res[boutKey(M.tasks[f.task])];
      if (!r) return null;
      if (f.k === 'win') return r.winner;
      return known(f.task).find(x => x !== null && x !== r.winner) ?? null;
    };
    const out = t.feeds.map(side);
    sidesOf.set(task, out);
    return out;
  };
  const byCourt = M.courts.map(() => [] as Bout[]);
  for (const b of tt.bouts) if (M.done[b.task] < 0) byCourt[b.court].push(b);
  byCourt.forEach((list, c) => {
    list.sort((a, b) => a.start - b.start || a.no - b.no);
    const q = queues[c];
    for (const b of list) {
      if (q.length >= n) break;
      const t = M.tasks[b.task];
      const key = boutKey(t);
      if (t.label.kind === 'score') {
        const sc = s.scores[b.catId] ?? {};
        const all = performers(s, b.catId);
        const per = all.length ? (b.end - b.start) / all.length : 0;
        const left = all.filter(id => !sc[id]);
        left.forEach((id, k) => {
          if (q.length < n) q.push({ court: c, ahead: q.length, bout: b, catId: b.catId, key, sides: [id], ready: [], start: Math.round(b.start + k * per) });
        });
      } else {
        q.push({ court: c, ahead: q.length, bout: b, catId: b.catId, key, sides: known(b.task), ready: [], start: b.start });
      }
    }
  });
  // Who is in the bout on now on each court.
  const athletes = new Map(s.entries.map(e => [e.id, e.athleteIds]));
  const onNow = queues.map(q => new Set((q[0]?.sides ?? []).flatMap(id => (id ? athletes.get(id) ?? [] : []))));
  for (const q of queues) for (const it of q) {
    it.ready = it.sides.map(id => {
      if (!id) return 'tbd';
      const busy = (athletes.get(id) ?? []).some(a => onNow.some((set, c) => c !== it.court && set.has(a)));
      if (busy) return 'elsewhere';
      return s.arrivals[it.catId]?.[it.key]?.[id] !== undefined ? 'here' : 'missing';
    });
  }
  return queues;
}

/** Alerts wait until a bout is this close (seconds): a court may stand idle for a while (lunch, the other event). */
export const ALERT_WINDOW = 20 * 60;

/**
 * The items HQ is told about: a competitor not there yet, `alertAhead` or fewer bouts before (0: none) and,
 * given the time now, expected within ALERT_WINDOW.
 */
export function waitAlerts(queues: WaitItem[][], alertAhead: number, now = -1): WaitItem[] {
  if (alertAhead <= 0) return [];
  return queues.flat().filter(it => it.ahead <= alertAhead && it.ready.includes('missing') && (now < 0 || it.start - now <= ALERT_WINDOW))
    .sort((a, b) => a.ahead - b.ahead || a.start - b.start);
}
