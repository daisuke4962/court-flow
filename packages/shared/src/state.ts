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
  | { t: 'withdrawn'; entryId: string; withdrawn: boolean };

export interface State {
  settings: Settings;
  days: Day[];
  athletes: Athlete[];
  entries: Entry[];
}

export function initialState(): State {
  return { settings: { ...DEFAULT_SETTINGS, bout: { ...DEFAULT_SETTINGS.bout } }, days: [defaultDay()], athletes: [], entries: [] };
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
    default:
      return { code: 'unknown' };
  }
}

const upsert = <T extends { id: string }>(xs: T[], x: T) =>
  xs.some(y => y.id === x.id) ? xs.map(y => (y.id === x.id ? x : y)) : [...xs, x];

export function apply(s: State, a: Action): State {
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
