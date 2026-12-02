// Categories are the organiser's own: a name and, optionally, who may enter (sex, age or school
// year, weight, rank). The app only sorts entries into them; it holds no weight standards of its own.
// An entry sheet that already names each entry's category is followed as it is.
import { ageOn, type Athlete, type Entry, type EntryType, type EventKind } from './entries.ts';
import { checkBout, type BoutTime, type Day, type Settings } from './settings.ts';

export type CatSex = 'M' | 'F' | 'X';
/** How a category is decided. 'score' (each performs, ranked by score) is for poomsae only. */
export type Format = 'bracket' | 'roundRobin' | 'score';

export interface Category {
  id: string;
  name: string;
  event: EventKind;
  type: EntryType;
  /** X: anyone (mixed or open). */
  sex: CatSex;
  /** Age in years on the age-base date. Null ends are open. */
  ageMin: number | null;
  ageMax: number | null;
  /** School years (normalised, see GRADES). Empty: any. */
  grades: string[];
  /** Kyorugi weight: over `weightOver` up to and including `weightUpTo` kg. Null ends are open. */
  weightOver: number | null;
  weightUpTo: number | null;
  /** Rank as an ordinal (see rankOrdinal). Null ends are open. */
  rankMin: number | null;
  rankMax: number | null;
  format: Format;
  /** The day it is held, by day id. '' means the first day. */
  dayId: string;
  /** Its own bout time, or null for the tournament's. */
  bout: BoutTime | null;
}

export const GRADES = ['年少', '年中', '年長', '小1', '小2', '小3', '小4', '小5', '小6', '中1', '中2', '中3', '高1', '高2', '高3', '一般'] as const;

/** A school year as people write it (小学3年, 小３, 中学1年生, 高校2年) -> 小3 / 中1 / 高2 …, or '' if unknown. */
export function normalizeGrade(s: string): string {
  const v = s.normalize('NFKC').replace(/\s+/g, '').replace(/年生$/, '年');
  if ((GRADES as readonly string[]).includes(v)) return v;
  let m = /^(?:小学校?|小)(\d)年?$/.exec(v);
  if (m && +m[1] >= 1 && +m[1] <= 6) return `小${m[1]}`;
  m = /^(?:中学校?|中)(\d)年?$/.exec(v);
  if (m && +m[1] >= 1 && +m[1] <= 3) return `中${m[1]}`;
  m = /^(?:高校|高等学校|高)(\d)年?$/.exec(v);
  if (m && +m[1] >= 1 && +m[1] <= 3) return `高${m[1]}`;
  if (/^(年少|年中|年長)(組|さん)?$/.test(v)) return v.slice(0, 2);
  if (/^(一般|大学|社会人|成人)/.test(v)) return '一般';
  return '';
}

/**
 * Rank as a number to compare: 10級 = 0 … 1級 = 9, then 初段/1段/1品 = 10 … 9段 = 18. Null if unreadable.
 * Kukkiwon poom (for under-15s) counts as the same dan.
 */
export function rankOrdinal(s: string): number | null {
  const v = s.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  if (!v) return null;
  let m = /^(\d{1,2})(級|kyu|gup|geup)$/.exec(v);
  if (m && +m[1] >= 1 && +m[1] <= 10) return 10 - +m[1];
  if (/^(初段|初品)$/.test(v)) return 10;
  m = /^(\d)(段|品|dan|poom)$/.exec(v);
  if (m && +m[1] >= 1 && +m[1] <= 9) return 9 + +m[1];
  m = /^(dan|poom)(\d)$/.exec(v);
  if (m && +m[2] >= 1 && +m[2] <= 9) return 9 + +m[2];
  return null;
}
export const RANK_MAX = 18;
/** The label of a rank ordinal, for the screens. */
export const rankLabel = (n: number) => (n < 10 ? `${10 - n}級` : n === 10 ? '初段' : `${n - 9}段`);

/** The date ages are counted on: the first day with a date (else `today`), or the 31st of December of that year. */
export function ageBaseDate(settings: Settings, days: Day[], today: string): string {
  const first = days.find(d => d.date)?.date || today;
  return settings.ageBase === 'yearEnd' ? `${first.slice(0, 4)}-12-31` : first;
}

const normName = (s: string) => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase();

export function blankCategory(id: string, event: EventKind = 'K'): Category {
  return {
    id, name: '', event, type: 'single', sex: 'X', ageMin: null, ageMax: null, grades: [],
    weightOver: null, weightUpTo: null, rankMin: null, rankMax: null, format: event === 'P' ? 'score' : 'bracket', dayId: '', bout: null,
  };
}

export type CategoryProblem = 'name' | 'nameTaken' | 'event' | 'sex' | 'age' | 'grades' | 'weight' | 'rank' | 'format' | 'day' | 'bout';

const okNum = (v: unknown, lo: number, hi: number) => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi);
const okInt = (v: unknown, lo: number, hi: number) => v === null || (Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi);

export function checkCategory(c: Category, others: Category[], days: Day[]): CategoryProblem[] {
  const out: CategoryProblem[] = [];
  if (!c || typeof c.id !== 'string' || !c.id) return ['name'];
  if (typeof c.name !== 'string' || !c.name.trim() || c.name.length > 120) out.push('name');
  else if (others.some(o => o.id !== c.id && normName(o.name) === normName(c.name))) out.push('nameTaken');
  if (!['K', 'P'].includes(c.event) || !['single', 'pair', 'team'].includes(c.type) || (c.event === 'K' && c.type !== 'single')) out.push('event');
  if (!['M', 'F', 'X'].includes(c.sex)) out.push('sex');
  if (!okInt(c.ageMin, 0, 120) || !okInt(c.ageMax, 0, 120) || (c.ageMin !== null && c.ageMax !== null && c.ageMin > c.ageMax)) out.push('age');
  if (!Array.isArray(c.grades) || c.grades.some(g => !(GRADES as readonly string[]).includes(g))) out.push('grades');
  if (!okNum(c.weightOver, 0, 300) || !okNum(c.weightUpTo, 0, 300) || (c.weightOver !== null && c.weightUpTo !== null && c.weightOver >= c.weightUpTo)) out.push('weight');
  if (!okInt(c.rankMin, 0, RANK_MAX) || !okInt(c.rankMax, 0, RANK_MAX) || (c.rankMin !== null && c.rankMax !== null && c.rankMin > c.rankMax)) out.push('rank');
  if (!['bracket', 'roundRobin', 'score'].includes(c.format) || (c.event === 'K' && c.format === 'score')) out.push('format');
  if (typeof c.dayId !== 'string' || (c.dayId !== '' && !days.some(d => d.id === c.dayId))) out.push('day');
  if (c.bout !== null && (typeof c.bout !== 'object' || checkBout(c.bout).length)) out.push('bout');
  return out;
}

/** Why an athlete does not fit a category, or null if they do. */
export type Misfit = 'sex' | 'noSex' | 'age' | 'noBirth' | 'grade' | 'noGrade' | 'weight' | 'noWeight' | 'rank';

export function athleteMisfit(c: Category, a: Athlete, on: string): Misfit | null {
  if (c.sex !== 'X' && a.sex !== c.sex) return a.sex ? 'sex' : 'noSex';
  if (c.ageMin !== null || c.ageMax !== null) {
    const age = ageOn(a.birth, on);
    if (age === null) return 'noBirth';
    if ((c.ageMin !== null && age < c.ageMin) || (c.ageMax !== null && age > c.ageMax)) return 'age';
  }
  if (c.grades.length && !c.grades.includes(normalizeGrade(a.grade))) return normalizeGrade(a.grade) ? 'grade' : 'noGrade';
  if (c.event === 'K' && (c.weightOver !== null || c.weightUpTo !== null)) {
    if (a.weight === null) return 'noWeight';
    if ((c.weightOver !== null && a.weight <= c.weightOver) || (c.weightUpTo !== null && a.weight > c.weightUpTo)) return 'weight';
  }
  if (c.rankMin !== null || c.rankMax !== null) {
    const r = rankOrdinal(a.rank);
    if (r === null || (c.rankMin !== null && r < c.rankMin) || (c.rankMax !== null && r > c.rankMax)) return 'rank';
  }
  return null;
}

/** Whether a category's conditions say anything at all. One with none takes the entries that fit no other. */
export const hasConditions = (c: Category) =>
  c.sex !== 'X' || c.ageMin !== null || c.ageMax !== null || c.grades.length > 0 || c.weightOver !== null || c.weightUpTo !== null || c.rankMin !== null || c.rankMax !== null;

export type Placement =
  | { kind: 'named'; categoryId: string }
  | { kind: 'fits'; categoryId: string }
  | { kind: 'several'; categoryIds: string[] }
  | { kind: 'none'; nearest: { categoryId: string; misfit: Misfit } | null };

/**
 * Where an entry belongs. A category named on the entry sheet (same name, ignoring spaces and width)
 * comes first; otherwise the categories of its event and type whose conditions every member meets.
 */
export function place(e: Entry, cats: Category[], athletes: Map<string, Athlete>, on: string): Placement {
  const mine = cats.filter(c => c.event === e.event && c.type === e.type);
  if (e.categoryHint) {
    const hit = mine.find(c => normName(c.name) === normName(e.categoryHint));
    if (hit) return { kind: 'named', categoryId: hit.id };
  }
  const members = e.athleteIds.map(id => athletes.get(id)).filter((a): a is Athlete => !!a);
  const fits: string[] = [];
  let nearest: { categoryId: string; misfit: Misfit } | null = null;
  for (const c of mine) {
    if (!hasConditions(c)) continue;
    const miss = members.map(a => athleteMisfit(c, a, on)).find(m => m !== null) ?? null;
    if (miss === null) fits.push(c.id);
    // The nearest miss: one that fails only on weight or age says more than one of the wrong sex.
    else if (!nearest || MISFIT_RANK[miss] > MISFIT_RANK[nearest.misfit]) nearest = { categoryId: c.id, misfit: miss };
  }
  // Nothing with conditions fits: a category without any (an open pair category, say) takes the entry.
  if (!fits.length) fits.push(...mine.filter(c => !hasConditions(c)).map(c => c.id));
  if (fits.length === 1) return { kind: 'fits', categoryId: fits[0] };
  if (fits.length > 1) return { kind: 'several', categoryIds: fits };
  return { kind: 'none', nearest };
}
const MISFIT_RANK: Record<Misfit, number> = { sex: 0, grade: 1, age: 2, rank: 3, noSex: 4, noGrade: 4, noBirth: 4, noWeight: 5, weight: 6 };

/**
 * The assignments the automatic sort would add: entries not yet placed that name a category or fit
 * exactly one. Entries already placed (by hand or earlier) are left where they are.
 */
export function autoAssign(entries: Entry[], cats: Category[], athletes: Map<string, Athlete>, on: string,
  assigned: Record<string, string>): [string, string][] {
  const out: [string, string][] = [];
  for (const e of entries) {
    if (assigned[e.id]) continue;
    const p = place(e, cats, athletes, on);
    if (p.kind === 'named' || p.kind === 'fits') out.push([e.id, p.categoryId]);
  }
  return out;
}

/** A category's people in the order they would be listed. */
export function entriesIn(catId: string, entries: Entry[], assigned: Record<string, string>): Entry[] {
  return entries.filter(e => assigned[e.id] === catId);
}

/**
 * The neighbour a small category could merge into: same event, type, sex, ages, grades and ranks, and
 * the next heavier weight (else the next lighter); without weights, the next older age band.
 */
export function mergeTarget(c: Category, cats: Category[]): Category | null {
  const same = (o: Category) => o.id !== c.id && o.event === c.event && o.type === c.type && o.sex === c.sex
    && o.rankMin === c.rankMin && o.rankMax === c.rankMax && o.grades.join() === c.grades.join();
  const byWeight = c.weightOver !== null || c.weightUpTo !== null;
  if (byWeight) {
    const ws = cats.filter(o => same(o) && o.ageMin === c.ageMin && o.ageMax === c.ageMax && (o.weightOver !== null || o.weightUpTo !== null));
    const key = (o: Category) => o.weightUpTo ?? Infinity;
    const heavier = ws.filter(o => key(o) > key(c)).sort((a, b) => key(a) - key(b))[0];
    const lighter = ws.filter(o => key(o) < key(c)).sort((a, b) => key(b) - key(a))[0];
    return heavier ?? lighter ?? null;
  }
  const as = cats.filter(o => same(o) && o.weightOver === null && o.weightUpTo === null && (o.ageMin !== null || o.ageMax !== null));
  const key = (o: Category) => o.ageMin ?? -1;
  const older = as.filter(o => key(o) > key(c)).sort((a, b) => key(a) - key(b))[0];
  const younger = as.filter(o => key(o) < key(c)).sort((a, b) => key(b) - key(a))[0];
  return older ?? younger ?? null;
}

/**
 * The category a merge leaves: the target, with conditions wide enough for both (the wider limit of
 * each, no limit if either has none). A weight name such as "小学生男子 +40kg" is renamed to match
 * the new band ("+30kg") unless that name is taken.
 */
export function widen(into: Category, from: Category, others: Category[]): Category {
  const lo = (a: number | null, b: number | null) => (a === null || b === null ? null : Math.min(a, b));
  const hi = (a: number | null, b: number | null) => (a === null || b === null ? null : Math.max(a, b));
  const grades = !into.grades.length || !from.grades.length ? [] : GRADES.filter(g => into.grades.includes(g) || from.grades.includes(g));
  const out: Category = {
    ...into,
    sex: into.sex === from.sex ? into.sex : 'X',
    ageMin: lo(into.ageMin, from.ageMin), ageMax: hi(into.ageMax, from.ageMax), grades,
    weightOver: lo(into.weightOver, from.weightOver), weightUpTo: hi(into.weightUpTo, from.weightUpTo),
    rankMin: lo(into.rankMin, from.rankMin), rankMax: hi(into.rankMax, from.rankMax),
  };
  const WEIGHT_NAME = /^(.*?)\s*[-+]\s*\d+(?:\.\d+)?\s*kg$/i;
  const a = WEIGHT_NAME.exec(into.name.normalize('NFKC')), b = WEIGHT_NAME.exec(from.name.normalize('NFKC'));
  if (a && b && normName(a[1]) === normName(b[1])) {
    const band = out.weightUpTo !== null ? `-${out.weightUpTo}kg` : out.weightOver !== null ? `+${out.weightOver}kg` : '';
    const name = band ? `${a[1].trim()} ${band}` : a[1].trim();
    if (name && !others.some(o => o.id !== into.id && o.id !== from.id && normName(o.name) === normName(name))) out.name = name;
  }
  return out;
}

// ---------- templates ----------

export interface WeightTable { id: string; ageMin: number; ageMax: number | null; M: number[]; F: number[] }

/**
 * World Taekwondo kyorugi weight categories (kg, "up to"; the last is "over" the previous). A
 * starting point the organiser checks and edits, not a rule the app enforces. WT counts age by the
 * year of birth, so these go with the "31 December" age base.
 */
export const WT_TABLES: WeightTable[] = [
  { id: 'cadet', ageMin: 12, ageMax: 14, M: [33, 37, 41, 45, 49, 53, 57, 61, 65], F: [29, 33, 37, 41, 44, 47, 51, 55, 59] },
  { id: 'junior', ageMin: 15, ageMax: 17, M: [45, 48, 51, 55, 59, 63, 68, 73, 78], F: [42, 44, 46, 49, 52, 55, 59, 63, 68] },
  { id: 'senior', ageMin: 17, ageMax: null, M: [54, 58, 63, 68, 74, 80, 87], F: [46, 49, 53, 57, 62, 67, 73] },
];

export interface Series {
  event: EventKind;
  type: EntryType;
  sexes: CatSex[];
  ageMin: number | null;
  ageMax: number | null;
  grades: string[];
  rankMin: number | null;
  rankMax: number | null;
  /** Upper weight limits. With limits, one category per limit plus one "over" the last; without, one category. */
  weights: number[];
  /** Name start, e.g. "小学生低学年". The sex and weight are added. */
  prefix: string;
  format: Format;
  dayId: string;
}

export interface SexWords { M: string; F: string; X: string }

/** A family of categories: one per sex and weight band. Names like "カデット男子 -33kg", "+65kg". */
export function makeSeries(s: Series, newId: () => string, words: SexWords): Category[] {
  const out: Category[] = [];
  const ws = [...new Set(s.weights)].filter(w => w > 0).sort((a, b) => a - b);
  for (const sex of s.sexes) {
    const base = { ...blankCategory('', s.event), type: s.type, sex, ageMin: s.ageMin, ageMax: s.ageMax, grades: s.grades,
      rankMin: s.rankMin, rankMax: s.rankMax, format: s.format, dayId: s.dayId };
    const head = `${s.prefix}${words[sex]}`.trim();
    if (s.event !== 'K' || !ws.length) {
      out.push({ ...base, id: newId(), name: head });
      continue;
    }
    ws.forEach((w, i) => out.push({ ...base, id: newId(), name: `${head} -${w}kg`, weightOver: i ? ws[i - 1] : null, weightUpTo: w }));
    out.push({ ...base, id: newId(), name: `${head} +${ws[ws.length - 1]}kg`, weightOver: ws[ws.length - 1], weightUpTo: null });
  }
  return out;
}

/** Reads "25, 30, 35" or "-25 -30 +35" into weight limits. Null if something cannot be read. */
export function readWeights(s: string): number[] | null {
  const parts = s.normalize('NFKC').split(/[\s,、/]+/).map(x => x.replace(/^[-+]|kg$/gi, '')).filter(Boolean);
  const ns = parts.map(Number);
  return ns.every(n => Number.isFinite(n) && n > 0 && n < 300) ? ns : null;
}

