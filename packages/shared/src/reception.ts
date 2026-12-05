// Reception at the venue: who has come, and, where the tournament weighs, each kyorugi competitor's
// weight against their category. One record per athlete per day. Reception only records: moving a
// competitor to another category, or withdrawing one who never came, stays with HQ.
import type { Athlete, Entry } from './entries.ts';
import type { Category } from './categories.ts';
import type { State } from './state.ts';

/**
 * An athlete has come (seconds from midnight, as in results), with their weight once weighed, and
 * whether HQ let a weight outside the category stand (cleared when they are weighed again).
 */
export interface CheckIn { at: number; kg?: number; allowed?: true }

/**
 * Where a competitor stands on the scales: within the category, over its upper limit, at or under its
 * lower limit, outside but let stand by HQ, not weighed yet, or nothing to weigh (no weigh-in, or no
 * weight category).
 */
export type Weigh = 'ok' | 'over' | 'under' | 'allowed' | 'todo' | 'none';

export interface ReceptionRow {
  athlete: Athlete;
  /** Their entries on the day, withdrawn ones left out. */
  entries: Entry[];
  /** The categories those entries are in. */
  cats: Category[];
  /** The kyorugi category with a weight limit they are weighed against, if any. */
  band: Category | null;
  checkin: CheckIn | null;
  weigh: Weigh;
  /** For over: kg above the upper limit. For under: kg at or below the lower limit (0 or less). */
  off: number;
}

export const hasBand = (c: Category) => c.event === 'K' && (c.weightOver !== null || c.weightUpTo !== null);

/** A weight against a category: over the upper limit (beyond the tolerance), at or under the lower, or fine. */
export function weighCheck(c: Category, kg: number, tolerance: number): { weigh: 'ok' | 'over' | 'under'; off: number } {
  if (c.weightUpTo !== null && kg > c.weightUpTo + tolerance + 1e-9) return { weigh: 'over', off: round2(kg - c.weightUpTo) };
  if (c.weightOver !== null && kg <= c.weightOver) return { weigh: 'under', off: round2(kg - c.weightOver) };
  return { weigh: 'ok', off: 0 };
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/** The day an entry competes on: its category's, else the first day. */
export function entryDayId(s: State, e: Entry, cats = new Map(s.categories.map(c => [c.id, c]))): string {
  const c = cats.get(s.assigned[e.id] ?? '');
  return c?.dayId || s.days[0]?.id || '';
}

/** Everyone who competes on a day, by club and then by reading, with how far reception has got with them. */
export function receptionRows(s: State, dayId: string): ReceptionRow[] {
  const cats = new Map(s.categories.map(c => [c.id, c]));
  const byAthlete = new Map<string, Entry[]>();
  for (const e of s.entries) {
    if (e.withdrawn || entryDayId(s, e, cats) !== dayId) continue;
    for (const id of e.athleteIds) byAthlete.set(id, [...(byAthlete.get(id) ?? []), e]);
  }
  const rows: ReceptionRow[] = [];
  for (const a of s.athletes) {
    const entries = byAthlete.get(a.id);
    if (!entries) continue;
    const mine = entries.map(e => cats.get(s.assigned[e.id] ?? '')).filter((c): c is Category => !!c);
    const band = entries.map(e => (e.event === 'K' && e.type === 'single' ? cats.get(s.assigned[e.id] ?? '') : undefined)).find(c => c && hasBand(c)) ?? null;
    const checkin = s.checkins[dayId]?.[a.id] ?? null;
    let weigh: Weigh = 'none', off = 0;
    if (s.settings.weighIn && band) {
      if (checkin?.kg === undefined) weigh = 'todo';
      else {
        ({ weigh, off } = weighCheck(band, checkin.kg, s.settings.weighTolerance));
        if (weigh !== 'ok' && checkin.allowed) weigh = 'allowed';
      }
    }
    rows.push({ athlete: a, entries, cats: mine, band, checkin, weigh, off });
  }
  const read = (a: Athlete) => a.kana || a.name;
  return rows.sort((x, y) => x.athlete.club.localeCompare(y.athlete.club, 'ja') || read(x.athlete).localeCompare(read(y.athlete), 'ja'));
}

export interface ReceptionCounts { total: number; here: number; toWeigh: number; weighed: number; off: number }

export function receptionCounts(rows: ReceptionRow[]): ReceptionCounts {
  const n = (f: (r: ReceptionRow) => boolean) => rows.filter(f).length;
  return {
    total: rows.length,
    here: n(r => !!r.checkin),
    toWeigh: n(r => r.weigh !== 'none'),
    weighed: n(r => r.weigh !== 'none' && r.weigh !== 'todo'),
    off: n(r => r.weigh === 'over' || r.weigh === 'under'),
  };
}

/** Why a reception record cannot be made, or null. A weight is 10 to 250 kg with at most 2 decimals. */
export function checkCheckin(s: State, dayId: string, athleteId: string, here: boolean, at: number, kg: number | null | undefined, allow?: boolean): string | null {
  if (typeof here !== 'boolean' || (allow !== undefined && typeof allow !== 'boolean')) return 'format';
  if (!Number.isFinite(at) || at < 0 || at >= 7 * 86400) return 'at';
  if (!s.days.some(d => d.id === dayId)) return 'day';
  if (!s.athletes.some(a => a.id === athleteId)) return 'athlete';
  if (kg !== undefined && kg !== null) {
    if (typeof kg !== 'number' || !(kg >= 10 && kg <= 250) || Math.abs(Math.round(kg * 100) - kg * 100) > 1e-6) return 'kg';
  }
  if (!here && (kg !== undefined || allow !== undefined)) return 'format';
  if (allow !== undefined && kg !== undefined) return 'format';
  if (!here && !s.checkins[dayId]?.[athleteId]) return 'notFound';
  return null;
}
