// A tournament is the sum of its record: every change the organiser makes is one action, written as
// one line, and the state is what you get by applying them in order. The server replays the record at
// start, so a crash or a restart comes back to exactly where it stopped.
//
// Rules that keep that safe for a long day:
//  - `check` decides whether an action may be applied, before anything is written. A refused action
//    never reaches the record.
//  - `apply` never fails on an action `check` accepted, and never reads the clock or chance. Anything
//    random (a draw) is decided before the action is made and travels inside it, so a replay with a
//    newer version of the app gives the same tournament.
//  - Replaying skips an action that no longer checks (it says so) rather than stopping.
import { checkDays, checkSettings, DEFAULT_SETTINGS, defaultDay, type Day, type Problem, type Settings } from './settings.ts';

/** Bumped when the record's lines change in a way an older app could not read. */
export const SCHEMA = 1;

export type Action =
  | { t: 'settings'; settings: Settings }
  | { t: 'days'; days: Day[] };

export interface State {
  settings: Settings;
  days: Day[];
}

export function initialState(): State {
  return { settings: { ...DEFAULT_SETTINGS, bout: { ...DEFAULT_SETTINGS.bout } }, days: [defaultDay()] };
}

/** Why an action was refused. `problems` lists the fields at fault, when there are any. */
export interface Refusal { code: 'invalid' | 'unknown'; problems?: Problem[] }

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
    default:
      return { code: 'unknown' };
  }
}

export function apply(s: State, a: Action): State {
  switch (a.t) {
    case 'settings': return { ...s, settings: a.settings };
    case 'days': return { ...s, days: a.days };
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
