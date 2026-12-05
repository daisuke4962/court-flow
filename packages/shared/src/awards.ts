// Awards: a category whose bouts (or scores) are all in waits for its award, and is marked once the
// medals are handed out. The medals are counted per person (a pair's or team's members each get one):
// what the whole tournament needs, what has been handed out, and what is still to come.
import type { Category } from './categories.ts';
import { categoryDone, placings } from './results.ts';
import type { State } from './state.ts';

export interface Medals { gold: number; silver: number; bronze: number }

const zero = (): Medals => ({ gold: 0, silver: 0, bronze: 0 });
const add = (m: Medals, place: number, n: number) => {
  if (place === 1) m.gold += n; else if (place === 2) m.silver += n; else if (place === 3) m.bronze += n;
};

/** Why an award cannot be marked (or taken back), or null. */
export function checkAwarded(s: State, catId: string, done: boolean, at: number): string | null {
  if (typeof done !== 'boolean') return 'format';
  if (!Number.isFinite(at) || at < 0 || at >= 7 * 86400) return 'at';
  if (!s.categories.some(c => c.id === catId)) return 'category';
  if (done && !categoryDone(s, catId)) return 'notDone';
  if (!done && s.awarded[catId] === undefined) return 'notFound';
  return null;
}

/** The entries still in a category (withdrawn ones left out). */
function inCategory(s: State, c: Category) {
  return s.entries.filter(e => !e.withdrawn && s.assigned[e.id] === c.id);
}

/**
 * The medals a category gives. Once it is over, from its places (ties included); before, from how many
 * are in it: one gold, a silver from two, and bronzes as the format gives them (a bracket of four or more
 * has two, or one with a third-place bout). A team counts as its largest team, so there are enough.
 */
export function categoryMedals(s: State, c: Category): Medals {
  const m = zero();
  const entries = inCategory(s, c);
  if (categoryDone(s, c.id)) {
    const size = new Map(s.entries.map(e => [e.id, e.athleteIds.length]));
    for (const p of placings(s, c.id)) add(m, p.place, size.get(p.entryId) ?? 1);
    return m;
  }
  const n = entries.length;
  if (!n) return m;
  const per = Math.max(1, ...entries.map(e => e.athleteIds.length));
  const bronzes = n < 3 ? 0 : c.format === 'bracket' && n >= 4 && !s.settings.thirdPlace ? 2 : 1;
  m.gold = per;
  if (n >= 2) m.silver = per;
  m.bronze = bronzes * per;
  return m;
}

export interface MedalCount { all: Medals; given: Medals; toCome: Medals }

/** The medals of the categories given (a day's, or all): in all, handed out, and still to come. */
export function medalCount(s: State, cats: Category[]): MedalCount {
  const all = zero(), given = zero(), toCome = zero();
  for (const c of cats) {
    const m = categoryMedals(s, c);
    const into = s.awarded[c.id] !== undefined ? given : toCome;
    for (const k of ['gold', 'silver', 'bronze'] as const) { all[k] += m[k]; into[k] += m[k]; }
  }
  return { all, given, toCome };
}

/** When a category's last result came in (seconds from midnight), for the order awards are given in. */
export function finishedAt(s: State, catId: string): number {
  const times = [...Object.values(s.results[catId] ?? {}), ...Object.values(s.scores[catId] ?? {})].map(r => r.at);
  return times.length ? Math.max(...times) : 0;
}

/** A day's categories that are over and wait for their award, those finished first coming first. */
export function awaitingAward(s: State, cats: Category[]): Category[] {
  return cats.filter(c => s.awarded[c.id] === undefined && categoryDone(s, c.id))
    .sort((a, b) => finishedAt(s, a.id) - finishedAt(s, b.id));
}
