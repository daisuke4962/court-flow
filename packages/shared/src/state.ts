// A tournament is the sum of its record: every change the organiser makes is one action, written as
// one line, and the state is what you get by applying them in order. The server replays the record at
// start, so a crash or a restart comes back to exactly where it stopped.
//
// Rules that keep that safe for a long day:
//  - `check` decides whether an action may be applied, before anything is written. A refused action
//    never reaches the record.
//  - `apply` never fails on an action `check` accepted, and never reads the clock or chance. Anything
//    random (a draw) or generated (ids) is decided before the action is made and travels inside it, so
//    a replay with a newer version of the app gives the same tournament.
//  - Replaying skips an action that no longer checks (it says so) rather than stopping.
import { checkDays, checkSettings, DEFAULT_SETTINGS, defaultDay, type Day, type Problem, type Settings } from './settings.ts';
import { checkAthlete, checkEntry, type Athlete, type Entry } from './entries.ts';
import { checkCategory, type Category } from './categories.ts';
import { checkDraw, type Draw } from './draw.ts';

/** Bumped when the record's lines change in a way an older app could not read. */
export const SCHEMA = 1;
export const MAX_IMPORT = 5000;

export type Action =
  | { t: 'settings'; settings: Settings }
  | { t: 'days'; days: Day[] }
  /** Adds athletes and their entries in one go (an entry sheet). */
  | { t: 'import'; source: string; athletes: Athlete[]; entries: Entry[] }
  /** Adds an athlete, or replaces the one with the same id. */
  | { t: 'athlete'; athlete: Athlete }
  /** Removes an athlete with their single entries; pairs and teams lose them as a member. */
  | { t: 'athleteRemoved'; id: string }
  /** Adds an entry, or replaces the one with the same id. */
  | { t: 'entry'; entry: Entry }
  | { t: 'entryRemoved'; id: string }
  | { t: 'withdrawn'; entryId: string; withdrawn: boolean }
  /** Adds a category, or replaces the one with the same id (its entries stay in it). */
  | { t: 'category'; category: Category }
  /** Adds several categories at once (a series, a template, or those of an earlier tournament). */
  | { t: 'categoriesAdded'; categories: Category[] }
  /** Removes a category; its entries become unassigned. */
  | { t: 'categoryRemoved'; id: string }
  /** Moves a category to a place in the list (the order categories are shown and printed in). */
  | { t: 'categoryMoved'; id: string; to: number }
  /** Puts entries into categories (null takes them out). */
  | { t: 'assign'; changes: [string, string | null][] }
  /**
   * Moves every entry of one category into another and removes the first. `category` is the target as
   * the merge leaves it (see `widen`), carried so a replay gives the same.
   */
  | { t: 'merge'; from: string; into: string; category?: Category }
  /** The seeds of a category, entry ids in seed order (entered by hand before the draw). */
  | { t: 'seeds'; categoryId: string; entryIds: string[] }
  /** Sets a category's draw: a new draw, or one changed by hand. The draw is made before, on the page. */
  | { t: 'draw'; categoryId: string; draw: Draw }
  | { t: 'drawLocked'; categoryId: string; locked: boolean }
  /** Removes a draw that is not confirmed. */
  | { t: 'drawRemoved'; categoryId: string };

export interface State {
  settings: Settings;
  days: Day[];
  athletes: Athlete[];
  entries: Entry[];
  categories: Category[];
  /** Entry id -> category id. */
  assigned: Record<string, string>;
  /** Category id -> seeded entry ids, in seed order. */
  seeds: Record<string, string[]>;
  /** Category id -> its draw. */
  draws: Record<string, Draw>;
}

export function initialState(): State {
  return { settings: { ...DEFAULT_SETTINGS, bout: { ...DEFAULT_SETTINGS.bout } }, days: [defaultDay()], athletes: [], entries: [], categories: [], assigned: {}, seeds: {}, draws: {} };
}

/** Why an action was refused. `problems` lists the fields at fault, when there are any. */
export interface Refusal { code: 'invalid' | 'unknown' | 'notFound'; problems?: Problem[]; detail?: string[] }

const invalid = (detail: string[]): Refusal => ({ code: 'invalid', detail });

export function check(s: State, a: Action): Refusal | null {
  switch (a?.t) {
    case 'settings': {
      const problems = checkSettings(a.settings);
      // Switching to one event leaves no room for a fixed poomsae/kyorugi split.
      if (!problems.length) problems.push(...checkDays(s.days, a.settings.events).filter(p => p.field.endsWith('poomsaeCourts')));
      return problems.length ? { code: 'invalid', problems } : null;
    }
    case 'days': {
      const problems = checkDays(a.days, s.settings.events);
      return problems.length ? { code: 'invalid', problems } : null;
    }
    case 'import': {
      if (!Array.isArray(a.athletes) || !Array.isArray(a.entries) || typeof a.source !== 'string') return invalid(['format']);
      if (a.athletes.length + s.athletes.length > MAX_IMPORT) return invalid(['tooMany']);
      const ids = new Set([...s.athletes.map(x => x.id), ...s.entries.map(x => x.id)]);
      const athletes = new Map(s.athletes.map(x => [x.id, x]));
      for (const x of a.athletes) {
        const p = checkAthlete(x);
        if (p.length) return invalid([`athlete:${x?.id}:${p.join(',')}`]);
        if (ids.has(x.id)) return invalid([`id:${x.id}`]);
        ids.add(x.id);
        athletes.set(x.id, x);
      }
      const entries = [...s.entries];
      for (const e of a.entries) {
        if (ids.has(e?.id)) return invalid([`id:${e?.id}`]);
        const p = checkEntry(e, athletes, entries);
        if (p.length) return invalid([`entry:${e.id}:${p.join(',')}`]);
        ids.add(e.id);
        entries.push(e);
      }
      return null;
    }
    case 'athlete': {
      const p = checkAthlete(a.athlete);
      if (p.length) return invalid(p);
      if (s.entries.some(e => e.id === a.athlete.id)) return invalid(['id']);
      return null;
    }
    case 'athleteRemoved':
      return s.athletes.some(x => x.id === a.id) ? null : { code: 'notFound' };
    case 'entry': {
      if (s.athletes.some(x => x.id === a.entry?.id)) return invalid(['id']);
      const p = checkEntry(a.entry, new Map(s.athletes.map(x => [x.id, x])), s.entries);
      return p.length ? invalid(p) : null;
    }
    case 'entryRemoved':
      return s.entries.some(x => x.id === a.id) ? null : { code: 'notFound' };
    case 'withdrawn':
      if (typeof a.withdrawn !== 'boolean') return invalid(['format']);
      return s.entries.some(x => x.id === a.entryId) ? null : { code: 'notFound' };
    case 'category': {
      const p = checkCategory(a.category, s.categories, s.days);
      return p.length ? invalid(p) : null;
    }
    case 'categoriesAdded': {
      if (!Array.isArray(a.categories) || a.categories.length + s.categories.length > 2000) return invalid(['tooMany']);
      const all = [...s.categories];
      for (const c of a.categories) {
        if (all.some(x => x.id === c?.id)) return invalid([`id:${c?.id}`]);
        const p = checkCategory(c, all, s.days);
        if (p.length) return invalid([`${c?.name}:${p.join(',')}`]);
        all.push(c);
      }
      return null;
    }
    case 'categoryRemoved':
      return s.categories.some(c => c.id === a.id) ? null : { code: 'notFound' };
    case 'categoryMoved':
      if (!Number.isInteger(a.to) || a.to < 0 || a.to >= s.categories.length) return invalid(['to']);
      return s.categories.some(c => c.id === a.id) ? null : { code: 'notFound' };
    case 'assign': {
      if (!Array.isArray(a.changes) || a.changes.length > 10000) return invalid(['format']);
      const es = new Map(s.entries.map(e => [e.id, e]));
      const cs = new Map(s.categories.map(c => [c.id, c]));
      for (const ch of a.changes) {
        if (!Array.isArray(ch) || ch.length !== 2) return invalid(['format']);
        const [eid, cid] = ch;
        const e = es.get(eid);
        if (!e) return invalid([`entry:${eid}`]);
        if (cid === null) continue;
        const c = cs.get(cid);
        if (!c) return invalid([`category:${cid}`]);
        if (c.event !== e.event || c.type !== e.type) return invalid([`kind:${eid}`]);
      }
      return null;
    }
    case 'merge': {
      const from = s.categories.find(c => c.id === a.from), into = s.categories.find(c => c.id === a.into);
      if (!from || !into) return { code: 'notFound' };
      if (from.id === into.id || from.event !== into.event || from.type !== into.type) return invalid(['kind']);
      if (a.category !== undefined) {
        const c = a.category;
        if (!c || c.id !== into.id || c.event !== into.event || c.type !== into.type) return invalid(['kind']);
        const problems = checkCategory(c, s.categories.filter(o => o.id !== from.id), s.days);
        if (problems.length) return invalid(problems);
      }
      return null;
    }
    case 'seeds': {
      if (!s.categories.some(c => c.id === a.categoryId)) return { code: 'notFound' };
      if (!Array.isArray(a.entryIds) || new Set(a.entryIds).size !== a.entryIds.length) return invalid(['format']);
      if (a.entryIds.some(id => s.assigned[id] !== a.categoryId)) return invalid(['member']);
      return null;
    }
    case 'draw': {
      const c = s.categories.find(x => x.id === a.categoryId);
      if (!c) return { code: 'notFound' };
      const members = new Set(Object.keys(s.assigned).filter(id => s.assigned[id] === c.id));
      const problems = checkDraw(a.draw, c, members);
      return problems.length ? invalid(problems) : null;
    }
    case 'drawLocked':
      if (!s.draws[a.categoryId]) return { code: 'notFound' };
      return typeof a.locked === 'boolean' ? null : invalid(['format']);
    case 'drawRemoved': {
      const d = s.draws[a.categoryId];
      if (!d) return { code: 'notFound' };
      return d.locked ? invalid(['locked']) : null;
    }
    default:
      return { code: 'unknown' };
  }
}

const upsert = <T extends { id: string }>(xs: T[], x: T) =>
  xs.some(y => y.id === x.id) ? xs.map(y => (y.id === x.id ? x : y)) : [...xs, x];

/**
 * Keeps the assignments true to what exists: an entry that is gone, or whose category is gone or no
 * longer of its event and type, is taken out. Seeds and draws keep only the category's own entries (a
 * place left empty becomes a bye), and a draw goes when its category does or changes format. Run after
 * every change.
 */
function tidy(s: State): State {
  const es = new Map(s.entries.map(e => [e.id, e]));
  const cs = new Map(s.categories.map(c => [c.id, c]));
  let changed = false;
  const assigned: Record<string, string> = {};
  for (const [eid, cid] of Object.entries(s.assigned)) {
    const e = es.get(eid), c = cs.get(cid);
    if (e && c && c.event === e.event && c.type === e.type) assigned[eid] = cid; else changed = true;
  }
  // Categories on a day that was removed go back to the first day.
  const dayIds = new Set(s.days.map(d => d.id));
  const lost = s.categories.some(c => c.dayId && !dayIds.has(c.dayId));
  const categories = lost ? s.categories.map(c => (c.dayId && !dayIds.has(c.dayId) ? { ...c, dayId: '' } : c)) : s.categories;
  let out = changed || lost ? { ...s, assigned, categories } : s;

  const own = (cid: string) => (id: string | null) => id !== null && out.assigned[id] === cid;
  let seedsChanged = false;
  const seeds: Record<string, string[]> = {};
  for (const [cid, ids] of Object.entries(out.seeds)) {
    const kept = cs.has(cid) ? ids.filter(own(cid)) : [];
    if (kept.length !== ids.length || !kept.length) seedsChanged = true;
    if (kept.length) seeds[cid] = kept;
  }
  let drawsChanged = false;
  const draws: Record<string, Draw> = {};
  for (const [cid, d] of Object.entries(out.draws)) {
    const c = out.categories.find(x => x.id === cid);
    if (!c || c.format !== d.format) { drawsChanged = true; continue; }
    const mine = own(cid);
    if (d.slots.every(x => x === null || mine(x))) { draws[cid] = d; continue; }
    drawsChanged = true;
    draws[cid] = { ...d, slots: d.format === 'bracket' ? d.slots.map(x => (mine(x) ? x : null)) : d.slots.filter(mine) };
  }
  if (seedsChanged) out = { ...out, seeds };
  if (drawsChanged) out = { ...out, draws };
  return out;
}

export function apply(s: State, a: Action): State {
  return tidy(applyRaw(s, a));
}

function applyRaw(s: State, a: Action): State {
  switch (a.t) {
    case 'settings': return { ...s, settings: a.settings };
    case 'days': return { ...s, days: a.days };
    case 'import': return { ...s, athletes: [...s.athletes, ...a.athletes], entries: [...s.entries, ...a.entries] };
    case 'athlete': return { ...s, athletes: upsert(s.athletes, a.athlete) };
    case 'athleteRemoved': {
      const entries = s.entries
        .map(e => (e.athleteIds.includes(a.id) ? { ...e, athleteIds: e.athleteIds.filter(x => x !== a.id) } : e))
        .filter(e => e.athleteIds.length > 0);
      return { ...s, athletes: s.athletes.filter(x => x.id !== a.id), entries };
    }
    case 'entry': return { ...s, entries: upsert(s.entries, a.entry) };
    case 'entryRemoved': return { ...s, entries: s.entries.filter(e => e.id !== a.id) };
    case 'withdrawn': return { ...s, entries: s.entries.map(e => (e.id === a.entryId ? { ...e, withdrawn: a.withdrawn } : e)) };
    case 'category': return { ...s, categories: upsert(s.categories, a.category) };
    case 'categoriesAdded': return { ...s, categories: [...s.categories, ...a.categories] };
    case 'categoryRemoved': return { ...s, categories: s.categories.filter(c => c.id !== a.id) };
    case 'seeds': return { ...s, seeds: { ...s.seeds, [a.categoryId]: a.entryIds } };
    case 'draw': return { ...s, draws: { ...s.draws, [a.categoryId]: a.draw } };
    case 'drawLocked': return { ...s, draws: { ...s.draws, [a.categoryId]: { ...s.draws[a.categoryId], locked: a.locked } } };
    case 'drawRemoved': {
      const draws = { ...s.draws };
      delete draws[a.categoryId];
      return { ...s, draws };
    }
    case 'categoryMoved': {
      const c = s.categories.find(x => x.id === a.id)!;
      const rest = s.categories.filter(x => x.id !== a.id);
      return { ...s, categories: [...rest.slice(0, a.to), c, ...rest.slice(a.to)] };
    }
    case 'assign': {
      const assigned = { ...s.assigned };
      for (const [eid, cid] of a.changes) { if (cid === null) delete assigned[eid]; else assigned[eid] = cid; }
      return { ...s, assigned };
    }
    case 'merge': {
      const assigned = { ...s.assigned };
      for (const [eid, cid] of Object.entries(assigned)) if (cid === a.from) assigned[eid] = a.into;
      const cats = s.categories.filter(c => c.id !== a.from);
      return { ...s, assigned, categories: a.category ? cats.map(c => (c.id === a.into ? a.category! : c)) : cats };
    }
  }
}

/** Replays a record. Returns the state and how many actions were skipped because they no longer check. */
export function replay(actions: Action[]): { state: State; skipped: number } {
  let state = initialState();
  let skipped = 0;
  for (const a of actions) {
    if (check(state, a)) { skipped++; continue; }
    state = apply(state, a);
  }
  return { state, skipped };
}
