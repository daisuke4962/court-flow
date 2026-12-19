// Random weigh-in (WT Competition Rules, Article 9.2). On the morning of competition, some contestants
// of each kyorugi weight category, drawn by computer at most two hours before the start, are weighed
// once more, with 5% over the category's upper limit allowed. Underweight is not checked, and team
// events have none. How many are drawn follows the number of contestants (9.2.1), unless the technical
// delegate decides otherwise. The app draws and records; disqualifying a contestant who fails or does not
// come stays with HQ (a withdrawal, as for anyone who leaves before their bouts).
import type { Category } from './categories.ts';
import type { State } from './state.ts';

/** One category's draw: when, how many by the rule and how many drawn, who was in it, and who was drawn. */
export interface RandomDraw {
  /** Seconds from midnight, as in results. */
  at: number;
  /** What Article 9.2.1 gives for the pool, kept so a different number chosen by the TD shows. */
  rule: number;
  /** Entry ids in the draw, and those drawn (in the order drawn). */
  pool: string[];
  picked: string[];
}

/** A drawn contestant on the scales: their weight, or that they did not come. Weighed only once. */
export interface RandomWeight { at: number; kg?: number; absent?: true }

/** How far over the upper limit a random weigh-in allows (Article 9.2.2). */
export const RANDOM_MARGIN = 0.05;

/**
 * Article 9.2.1: more than 32 contestants, 20% (rounded up: the rule gives no rounding); 17 to 32, six;
 * 9 to 16, four; 4 to 8, two; fewer than 4, none.
 */
export function ruleCount(contestants: number): number {
  if (contestants > 32) return Math.ceil(contestants / 5);
  if (contestants >= 17) return 6;
  if (contestants >= 9) return 4;
  if (contestants >= 4) return 2;
  return 0;
}

/** A category that can have a random weigh-in: individual kyorugi with an upper weight limit. */
export const randomable = (c: Category) => c.event === 'K' && c.type === 'single' && c.weightUpTo !== null;

/** The heaviest a drawn contestant may be: the upper limit and 5%, and the tournament's weigh-in tolerance. */
export function randomLimit(c: Category, tolerance: number): number {
  return Math.round(((c.weightUpTo ?? 0) * (1 + RANDOM_MARGIN) + tolerance) * 100) / 100;
}

/**
 * Who can be drawn in a category: its entries, less those withdrawn and, where the tournament weighs at
 * reception, those whose weight there is outside the category (and not let stand by HQ). Not weighed
 * yet is in: the general weigh-in may have been held the day before, outside the app.
 */
export function randomPool(s: State, c: Category): string[] {
  const first = s.days[0]?.id;
  const day = s.checkins[c.dayId || first] ?? {};
  const tol = s.settings.weighTolerance;
  return s.entries
    .filter(e => s.assigned[e.id] === c.id && !e.withdrawn)
    .filter(e => {
      if (!s.settings.weighIn) return true;
      const ci = day[e.athleteIds[0]];
      if (ci?.kg === undefined || ci.allowed) return true;
      const up = c.weightUpTo, over = c.weightOver;
      return !((up !== null && ci.kg > up + tol + 1e-9) || (over !== null && ci.kg <= over));
    })
    .map(e => e.id);
}

/** The day's categories that can have a random weigh-in, in the categories' order. */
export function randomCategories(s: State, dayId: string): Category[] {
  const first = s.days[0]?.id;
  return s.categories.filter(c => randomable(c) && (c.dayId || first) === dayId);
}

/** `n` of the pool, drawn without repeats. `rnd` gives a number in [0, 1) (the page uses crypto). */
export function drawRandom(pool: string[], n: number, rnd: () => number): string[] {
  const xs = [...pool];
  const k = Math.max(0, Math.min(n, xs.length));
  for (let i = 0; i < k; i++) {
    const j = i + Math.floor(rnd() * (xs.length - i));
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs.slice(0, k);
}

export type RandomStatus = 'todo' | 'ok' | 'over' | 'absent';

/** A drawn contestant's result: not weighed yet, within the limit, over it, or did not come. */
export function randomStatus(w: RandomWeight | undefined, limit: number): { status: RandomStatus; off: number } {
  if (!w) return { status: 'todo', off: 0 };
  if (w.absent) return { status: 'absent', off: 0 };
  if (w.kg !== undefined && w.kg > limit + 1e-9) return { status: 'over', off: Math.round((w.kg - limit) * 100) / 100 };
  return { status: 'ok', off: 0 };
}

/** Whether anyone drawn in the category has been weighed or marked absent (then the draw stands). */
export const randomStarted = (s: State, catId: string) => (s.random[catId]?.picked ?? []).some(id => s.randomKg[id]);

const okAt = (at: unknown) => typeof at === 'number' && Number.isFinite(at) && at >= 0 && at < 7 * 86400;
const uniq = (xs: unknown) => Array.isArray(xs) && xs.every(x => typeof x === 'string' && x) && new Set(xs).size === xs.length;

/** Why a draw cannot be recorded, or null. The pool must be the category's, the drawn ones from it. */
export function checkRandomDraw(s: State, catId: string, d: RandomDraw): string | null {
  const c = s.categories.find(x => x.id === catId);
  if (!c) return 'notFound';
  if (!randomable(c)) return 'category';
  if (!d || !okAt(d.at) || !Number.isInteger(d.rule) || d.rule < 0 || !uniq(d.pool) || !uniq(d.picked)) return 'format';
  const pool = new Set(randomPool(s, c));
  if (!d.pool.length || d.pool.some(id => !pool.has(id))) return 'pool';
  if (!d.picked.length || d.picked.some(id => !d.pool.includes(id))) return 'picked';
  if (randomStarted(s, catId)) return 'weighed';
  return null;
}

/** Why a random weight cannot be recorded, or null. Only a drawn contestant; a weight is 10 to 250 kg. */
export function checkRandomWeight(s: State, entryId: string, kg: number | null, absent: boolean, at: number): string | null {
  if (typeof absent !== 'boolean' || !okAt(at)) return 'format';
  if (!Object.values(s.random).some(d => d.picked.includes(entryId))) return 'notFound';
  if (kg !== null) {
    if (typeof kg !== 'number' || !(kg >= 10 && kg <= 250) || Math.abs(Math.round(kg * 100) - kg * 100) > 1e-6) return 'kg';
    if (absent) return 'format';
  }
  return null;
}
