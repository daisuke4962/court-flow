// Reception split over several desks, so several helpers can check people in at once. Each desk takes a
// share of the day's categories, or of its clubs; a desk's device lists only its own competitors (a
// search still finds everyone). A competitor in more than one category goes to the desk of the one that
// starts first that day. A day without a plan has one desk, as before.
import type { Category } from './categories.ts';
import type { ReceptionRow } from './reception.ts';
import { dayTimetable } from './bouts.ts';
import type { State } from './state.ts';

export type DeskBy = 'category' | 'club';
export const DESK_BY: readonly DeskBy[] = ['category', 'club'];
export const MAX_DESKS = 10;
const MAX_KEYS = 3000;

/**
 * How a day's reception is split: by category or by club, over `count` desks (numbered from 1). `of`
 * gives each category id (or club name; '' is "no club") its desk; anything not in it is desk 1.
 */
export interface DeskPlan { by: DeskBy; count: number; of: Record<string, number> }

/** Why a desk plan cannot be saved, or null. Null as the plan takes the split away. */
export function checkDesks(s: State, dayId: string, plan: DeskPlan | null): string | null {
  if (!s.days.some(d => d.id === dayId)) return 'day';
  if (plan === null) return null;
  if (!plan || typeof plan !== 'object' || !DESK_BY.includes(plan.by)) return 'format';
  if (!Number.isInteger(plan.count) || plan.count < 2 || plan.count > MAX_DESKS) return 'count';
  if (!plan.of || typeof plan.of !== 'object' || Array.isArray(plan.of)) return 'format';
  const keys = Object.keys(plan.of);
  if (keys.length > MAX_KEYS || keys.some(k => k.length > 200)) return 'format';
  if (Object.values(plan.of).some(n => !Number.isInteger(n) || n < 1 || n > plan.count)) return 'desk';
  return null;
}

/** The day's split, or null when it has one desk. */
export const deskPlan = (s: State, dayId: string): DeskPlan | null => s.desks[dayId] ?? null;

/**
 * When each of the day's categories starts, for "the one that starts first": its published time, else
 * its time in the day's plan. A category with neither sorts after them, in list order.
 */
export function categoryStarts(s: State, dayId: string): Map<string, number> {
  const out = new Map<string, number>();
  const pub = s.published[dayId];
  if (pub && !pub.off) for (const [id, x] of Object.entries(pub.times)) out.set(id, x.start);
  const cats = dayCategories(s, dayId);
  const planned = new Map<string, number>();
  if (cats.some(c => !out.has(c.id))) {
    for (const b of dayTimetable(s, dayId)?.bouts ?? []) if (!(b.start >= (planned.get(b.catId) ?? Infinity))) planned.set(b.catId, b.start);
  }
  cats.forEach((c, i) => { if (!out.has(c.id)) out.set(c.id, planned.get(c.id) ?? 1e7 + i); });
  return out;
}

/** The categories on a day, in the order of the categories page. */
export function dayCategories(s: State, dayId: string): Category[] {
  const first = s.days[0]?.id;
  return s.categories.filter(c => (c.dayId || first) === dayId);
}

/** The category a competitor checks in for: the first of theirs to start that day (null if none). */
export function homeCategory(cats: Category[], starts: Map<string, number>): Category | null {
  let best: Category | null = null;
  for (const c of cats) if (!best || (starts.get(c.id) ?? Infinity) < (starts.get(best.id) ?? Infinity)) best = c;
  return best;
}

/** The desk a competitor goes to (1 when the day has one desk). */
export function deskOf(plan: DeskPlan | null, r: Pick<ReceptionRow, 'athlete' | 'cats'>, starts: Map<string, number>): number {
  if (!plan) return 1;
  const key = plan.by === 'club' ? r.athlete.club : homeCategory(r.cats, starts)?.id;
  return key === undefined ? 1 : plan.of[key] ?? 1;
}

/** Athlete id -> desk, for everyone on the day's reception list. */
export function desksOfRows(s: State, dayId: string, rows: ReceptionRow[]): Map<string, number> {
  const plan = deskPlan(s, dayId);
  const starts = plan?.by === 'category' ? categoryStarts(s, dayId) : new Map<string, number>();
  return new Map(rows.map(r => [r.athlete.id, deskOf(plan, r, starts)]));
}

/** One thing a desk takes: a category or a club, with how many competitors check in through it. */
export interface DeskItem { key: string; label: string; n: number }

/**
 * What can be shared out, in the order desks take them: the day's categories in list order, or its clubs
 * in Japanese collation order. A category counts only those for whom it is the first to start.
 */
export function deskItems(s: State, dayId: string, by: DeskBy, rows: ReceptionRow[]): DeskItem[] {
  if (by === 'club') {
    const n = new Map<string, number>();
    for (const r of rows) n.set(r.athlete.club, (n.get(r.athlete.club) ?? 0) + 1);
    return [...n].sort((a, b) => a[0].localeCompare(b[0], 'ja')).map(([key, k]) => ({ key, label: key, n: k }));
  }
  const starts = categoryStarts(s, dayId);
  const n = new Map<string, number>();
  for (const r of rows) {
    const c = homeCategory(r.cats, starts);
    if (c) n.set(c.id, (n.get(c.id) ?? 0) + 1);
  }
  return dayCategories(s, dayId).map(c => ({ key: c.id, label: c.name, n: n.get(c.id) ?? 0 }));
}

/**
 * Shares the items out over `count` desks in their order, each desk a run of neighbours (so a sign can
 * say "categories A to F"), with the busiest desk as light as it can be.
 */
export function balanceDesks(items: DeskItem[], count: number): Record<string, number> {
  const k = Math.max(1, Math.min(count, items.length));
  const w = items.map(x => x.n);
  const pre = [0];
  for (const x of w) pre.push(pre[pre.length - 1] + x);
  const sum = (i: number, j: number) => pre[j] - pre[i];
  const n = items.length;
  // best[d][j]: the lightest busiest desk when the first j items go to d desks; cut[d][j]: where the last starts.
  const best = Array.from({ length: k + 1 }, () => new Array<number>(n + 1).fill(Infinity));
  const cut = Array.from({ length: k + 1 }, () => new Array<number>(n + 1).fill(0));
  best[0][0] = 0;
  for (let d = 1; d <= k; d++) {
    for (let j = d; j <= n; j++) {
      for (let i = d - 1; i < j; i++) {
        const v = Math.max(best[d - 1][i], sum(i, j));
        // On a tie, the later cut keeps earlier desks fuller, so no desk is left with nothing.
        if (v <= best[d][j]) { best[d][j] = v; cut[d][j] = i; }
      }
    }
  }
  const of: Record<string, number> = {};
  let j = n;
  for (let d = k; d >= 1; d--) {
    const i = cut[d][j];
    for (let x = i; x < j; x++) of[items[x].key] = d;
    j = i;
  }
  return of;
}

/** A desk's share: its items, and its competitors here and in all. */
export interface DeskShare { desk: number; items: DeskItem[]; here: number; total: number }

export function deskShares(plan: DeskPlan, items: DeskItem[], rows: ReceptionRow[], desks: Map<string, number>): DeskShare[] {
  const out: DeskShare[] = Array.from({ length: plan.count }, (_, i) => ({ desk: i + 1, items: [], here: 0, total: 0 }));
  for (const x of items) out[(plan.of[x.key] ?? 1) - 1].items.push(x);
  for (const r of rows) {
    const d = out[(desks.get(r.athlete.id) ?? 1) - 1];
    d.total++;
    if (r.checkin) d.here++;
  }
  return out;
}
