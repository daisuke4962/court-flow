// Competitors and what they entered. One athlete is one person; an entry is one place in an event:
// a single competitor in kyorugi or poomsae, or a poomsae pair or team, which is one entry with its
// members inside. Withdrawing keeps the entry (so the record and printouts still show it).

export type Sex = 'M' | 'F' | '';
export type EventKind = 'K' | 'P';
export type EntryType = 'single' | 'pair' | 'team';

export interface Athlete {
  id: string;
  name: string;
  kana: string;
  sex: Sex;
  /** YYYY-MM-DD or '' */
  birth: string;
  /** School year as written (小3, 中1, 年長 …), for tournaments that group by it. */
  grade: string;
  club: string;
  /** Nationality as a three-letter code (JPN), or '' / missing when not known: then Referee Flow does not check it. */
  nat?: string;
  /** Prefecture or region, for keeping referees from the same region apart (Referee Flow). */
  region?: string;
  /** Declared weight in kg, or null. */
  weight: number | null;
  /** Belt or dan as written (3級, 初段, 1品 …). */
  rank: string;
  note: string;
}

export interface Entry {
  id: string;
  event: EventKind;
  type: EntryType;
  athleteIds: string[];
  /** A pair's or team's name. '' for a single competitor. */
  label: string;
  /** The category the entry form named, if it had such a column. Used when categories are assigned. */
  categoryHint: string;
  withdrawn: boolean;
}

export const TEAM_MIN = 3;
export const TEAM_MAX = 6;
export const MAX_TEXT = 120;

export function blankAthlete(id: string): Athlete {
  return { id, name: '', kana: '', sex: '', birth: '', grade: '', club: '', weight: null, rank: '', note: '' };
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** A real calendar date in YYYY-MM-DD. */
export function isRealDate(s: string): boolean {
  const m = DATE.exec(s);
  if (!m) return false;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

/** Age in whole years on a date (YYYY-MM-DD). Null if either is missing. */
export function ageOn(birth: string, on: string): number | null {
  if (!isRealDate(birth) || !isRealDate(on)) return null;
  const [by, bm, bd] = birth.split('-').map(Number);
  const [y, m, d] = on.split('-').map(Number);
  let age = y - by;
  if (m < bm || (m === bm && d < bd)) age--;
  return age;
}

/** The key two records of the same person share: the name without spaces or width differences, and the birth date. */
export function personKey(a: Pick<Athlete, 'name' | 'birth'>): string {
  return `${a.name.normalize('NFKC').replace(/\s+/g, '').toLowerCase()}|${a.birth}`;
}

export type AthleteProblem = 'name' | 'sex' | 'birth' | 'weight' | 'length' | 'nat';

export function checkAthlete(a: Athlete): AthleteProblem[] {
  const out: AthleteProblem[] = [];
  if (!a || typeof a.id !== 'string' || !a.id) return ['name'];
  if (typeof a.name !== 'string' || !a.name.trim()) out.push('name');
  if (!['M', 'F', ''].includes(a.sex)) out.push('sex');
  if (typeof a.birth !== 'string' || (a.birth !== '' && !isRealDate(a.birth))) out.push('birth');
  if (a.weight !== null && !(typeof a.weight === 'number' && a.weight >= 10 && a.weight <= 250)) out.push('weight');
  // Records from before these fields have neither.
  if (a.nat !== undefined && (typeof a.nat !== 'string' || (a.nat !== '' && !/^[A-Z]{3}$/.test(a.nat)))) out.push('nat');
  if (a.region !== undefined && (typeof a.region !== 'string' || a.region.length > MAX_TEXT)) out.push('length');
  for (const k of ['name', 'kana', 'grade', 'club', 'rank', 'note'] as const) {
    if (typeof a[k] !== 'string' || a[k].length > (k === 'note' ? 500 : MAX_TEXT)) { out.push('length'); break; }
  }
  return out;
}

export type EntryProblem = 'event' | 'type' | 'members' | 'unknownAthlete' | 'twice' | 'length';

/** What is wrong with an entry, given who exists and the other entries (the entry itself excluded). */
export function checkEntry(e: Entry, athletes: Map<string, Athlete>, others: Entry[]): EntryProblem[] {
  const out: EntryProblem[] = [];
  if (!e || typeof e.id !== 'string' || !e.id) return ['members'];
  if (e.event !== 'K' && e.event !== 'P') out.push('event');
  if (!['single', 'pair', 'team'].includes(e.type) || (e.event === 'K' && e.type !== 'single')) out.push('type');
  const ids = Array.isArray(e.athleteIds) ? e.athleteIds : [];
  const n = ids.length;
  const want = e.type === 'single' ? n === 1 : e.type === 'pair' ? n === 2 : n >= TEAM_MIN && n <= TEAM_MAX;
  if (!want || new Set(ids).size !== n) out.push('members');
  if (ids.some(id => !athletes.has(id))) out.push('unknownAthlete');
  // One place per person per kind of entry: a single kyorugi, a single poomsae, a pair, a team.
  if (ids.some(id => others.some(o => o.id !== e.id && o.event === e.event && o.type === e.type && o.athleteIds.includes(id)))) out.push('twice');
  if (typeof e.label !== 'string' || e.label.length > MAX_TEXT || typeof e.categoryHint !== 'string' || e.categoryHint.length > MAX_TEXT) out.push('length');
  if (typeof e.withdrawn !== 'boolean') out.push('type');
  return out;
}

/** Display name of an entry: the athlete's name, or the pair's/team's label (or members joined). */
export function entryName(e: Entry, athletes: Map<string, Athlete>): string {
  if (e.type === 'single') return athletes.get(e.athleteIds[0])?.name ?? '?';
  return e.label || e.athleteIds.map(id => athletes.get(id)?.name ?? '?').join('・');
}

/** Groups of athletes that look like the same person entered twice. */
export function duplicateGroups(athletes: Athlete[]): string[][] {
  const by = new Map<string, string[]>();
  for (const a of athletes) {
    const k = personKey(a);
    by.set(k, [...(by.get(k) ?? []), a.id]);
  }
  return [...by.values()].filter(g => g.length > 1);
}
