// What a doctor stop means for the athlete's other bouts and performances. Nothing here changes the
// state: HQ looks at the list and applies each item itself (a result, a withdrawal, or a mark that the
// next bout is a WDR), with the actions it already has.
import type { Incident } from './incidents.ts';
import { categoryBouts, type CatBout } from './results.ts';
import { dayOf } from './schedule.ts';
import type { State } from './state.ts';

/** A bout or poomsae group an athlete is (or was) in. */
export interface AthleteBout { catId: string; dayId: string; entryId: string; bout: CatBout }

/** Every bout and poomsae group with one of the athlete's entries in it, all days. */
export function athleteBouts(s: State, athleteId: string): AthleteBout[] {
  const mine = s.entries.filter(e => e.athleteIds.includes(athleteId));
  const out: AthleteBout[] = [];
  for (const c of s.categories) {
    const es = mine.filter(e => s.assigned[e.id] === c.id);
    if (!es.length) continue;
    const cb = categoryBouts(s, c.id);
    for (const b of cb?.bouts ?? []) {
      const e = b.label.kind === 'score'
        ? es.find(x => s.draws[c.id]?.slots.includes(x.id))
        : es.find(x => b.sides.includes(x.id));
      if (e) out.push({ catId: c.id, dayId: dayOf(c, s), entryId: e.id, bout: b });
    }
  }
  return out;
}

export type StopItem =
  /** The bout the record names, not decided yet: the opponent's win goes in (RSC or WDR). */
  | { k: 'bout'; catId: string; key: string; entryId: string; opponent: string | null; done: boolean }
  /** An entry with no result yet: it can be withdrawn as before. */
  | { k: 'withdraw'; catId: string; entryId: string; team: boolean; done: boolean }
  /**
   * An entry already in the results that can still meet bouts: it leaves by WDR. `ready` are its bouts
   * whose opponent is known (a WDR can go in now).
   */
  | { k: 'next'; catId: string; entryId: string; team: boolean; marked: boolean; ready: { key: string; opponent: string }[] };

/** Whether an entry is in any result (a bout it was a side of, or its poomsae score). */
const inResults = (s: State, catId: string, entryId: string, bouts: CatBout[]) =>
  !!s.scores[catId]?.[entryId] || bouts.some(b => b.result && b.sides.includes(entryId));

/** The bouts not decided yet that an entry is in, or could still reach (a winner's or a loser's way). */
function stillAhead(bouts: CatBout[], entryId: string): CatBout[] {
  const byTask = new Map(bouts.map(b => [b.task.id, b]));
  const memo = new Map<string, boolean>();
  const reach = (b: CatBout): boolean => {
    const m = memo.get(b.key);
    if (m !== undefined) return m;
    memo.set(b.key, false);
    const r = b.sides.includes(entryId) || b.task.feeds.some((f, i) => {
      if (b.sides[i] !== null || (f.k !== 'win' && f.k !== 'lose')) return false;
      const from = byTask.get(f.task);
      return !!from && !from.result && reach(from);
    });
    memo.set(b.key, r);
    return r;
  };
  return bouts.filter(b => !b.result && b.label.kind !== 'score' && reach(b));
}

/**
 * The list HQ sees after a doctor stop: the record's own bout, then each of the athlete's entries, all
 * days, as one item each. Empty without an athlete.
 */
export function stopPlan(s: State, x: Incident): StopItem[] {
  if (!x.athleteId) return [];
  const out: StopItem[] = [];
  const marks = new Set(x.doctor?.stopMarks ?? []);
  let own: { catId: string; key: string } | null = null;
  if (x.bout) {
    const b = categoryBouts(s, x.bout.catId)?.bouts.find(y => y.key === x.bout!.key);
    const e = b && b.label.kind !== 'score' ? s.entries.find(y => y.athleteIds.includes(x.athleteId) && b.sides.includes(y.id)) : undefined;
    if (b && e) {
      own = { catId: x.bout.catId, key: b.key };
      out.push({ k: 'bout', catId: x.bout.catId, key: b.key, entryId: e.id, opponent: b.sides.find(y => y !== null && y !== e.id) ?? null, done: !!b.result });
    }
  }
  for (const e of s.entries.filter(y => y.athleteIds.includes(x.athleteId))) {
    const catId = s.assigned[e.id] ?? '';
    const team = e.athleteIds.length > 1;
    // The record's own bout, not decided yet, covers its entry: its result comes first.
    if (out.some(i => i.k === 'bout' && !i.done && i.entryId === e.id)) continue;
    const bouts = catId ? categoryBouts(s, catId)?.bouts ?? [] : [];
    if (e.withdrawn || !catId || !inResults(s, catId, e.id, bouts)) {
      out.push({ k: 'withdraw', catId, entryId: e.id, team, done: e.withdrawn });
      continue;
    }
    // In the results already: what is left of its way through the category (nothing for a score given).
    const ahead = stillAhead(bouts, e.id).filter(b => !(own && own.catId === catId && own.key === b.key));
    if (!ahead.length) continue;
    out.push({
      k: 'next', catId, entryId: e.id, team, marked: marks.has(e.id),
      ready: ahead.filter(b => b.sides.includes(e.id) && b.sides.every(y => y !== null)).map(b => ({ key: b.key, opponent: b.sides.find(y => y !== e.id)! })),
    });
  }
  return out;
}

/** Entries marked "withdraws from the next bout" by a doctor stop, with the record's number. */
export function stopMarked(s: State): Map<string, number> {
  const m = new Map<string, number>();
  for (const x of s.incidents) if (x.doctor?.decision === 'stop') for (const id of x.doctor.stopMarks) m.set(id, x.no ?? 0);
  return m;
}
