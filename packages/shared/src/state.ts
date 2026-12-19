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
import { checkCertificate, type CertLayout } from './certificate.ts';
import { categoryBouts, checkArrival, checkResult, checkScore, hasResults, type BoutResult, type PoomsaeScore } from './results.ts';
import { checkCheckin, type CheckIn } from './reception.ts';
import { checkAwarded } from './awards.ts';
import { checkRoster, tidyDuty, type Duty } from './roster.ts';
import { checkDesks, type DeskPlan } from './desks.ts';
import { checkRandomDraw, checkRandomWeight, randomStarted, type RandomDraw, type RandomWeight } from './randomweigh.ts';
import { checkIncident, nextIncidentNo, tidyIncident, type Incident } from './incidents.ts';
import { checkChecked, checkChecklist, type CheckItem } from './checklist.ts';
import { addCall, checkCall, checkCallState, checkNotice, type CallState, type HelpCall, type Notice } from './messages.ts';

/** A day's plan: the categories each court takes, in order. The times are worked out from it. */
export interface Plan {
  courts: string[][];
  /** Made by hand, or by the automatic planner (then possibly changed by hand). */
  how: 'hand' | 'auto';
}

/**
 * One category in a published timetable: its court (from 0) and expected start and end, seconds from
 * midnight, and for a bracket the time and court of its final.
 */
export interface PublishedTime { court: number; start: number; end: number; final?: { court: number; start: number } }

/**
 * A day's timetable as it was published (a snapshot: later changes to the plan do not change it).
 * Once a day is published, no category starts before its published time (see schedule.ts).
 */
export interface Publication {
  /** When it was published, as the page's local time ("2026-12-03 18:20"). */
  at: string;
  /** 1 for the day's first publication, then 2, 3, ... */
  version: number;
  times: Record<string, PublishedTime>;
  /** Withdrawn: kept only so the next publication carries on the numbering. */
  off?: boolean;
  /** Bout numbers given out with it: "<category id>|<bout name>" -> [court, number] (bouts.ts). */
  nos?: Record<string, [number, number]>;
}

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
  | { t: 'drawRemoved'; categoryId: string }
  /** Sets a day's plan (made by hand, or found by the automatic planner on the page). */
  | { t: 'plan'; dayId: string; plan: Plan }
  | { t: 'planRemoved'; dayId: string }
  /** Publishes a day's timetable: the times worked out on the page from the plan at that moment. */
  | { t: 'publish'; dayId: string; at: string; times: Record<string, PublishedTime>; nos?: Record<string, [number, number]> }
  | { t: 'unpublish'; dayId: string }
  /** Records (or corrects) who won a bout and how. `bout` names it in its category (results.ts). */
  | { t: 'result'; categoryId: string; bout: string; result: BoutResult }
  | { t: 'resultRemoved'; categoryId: string; bout: string }
  /** A competitor has come to the waiting area for a bout (here), or that is taken back. `at` as in BoutResult. */
  | { t: 'arrived'; categoryId: string; bout: string; entryId: string; here: boolean; at: number }
  /** A poomsae score in a category ranked by score; null takes it away. `at` as in BoutResult; `tb` as in PoomsaeScore. */
  | { t: 'score'; categoryId: string; entryId: string; score: number | null; at: number; tb?: number }
  /** Where and how the certificates are printed. */
  | { t: 'certificate'; layout: CertLayout }
  /**
   * Reception: an athlete has come on a day (here), or that is taken back. `kg` records their weight
   * (null clears it; left out keeps what was there). `allow` is HQ letting a weight outside the
   * category stand, or taking that back; a new weight clears it. `at` as in BoutResult.
   */
  | { t: 'checkin'; dayId: string; athleteId: string; here: boolean; at: number; kg?: number | null; allow?: boolean }
  /** A category's medals have been handed out (done), or that is taken back. `at` as in BoutResult. */
  | { t: 'awarded'; categoryId: string; done: boolean; at: number }
  /** A staff device calls HQ. */
  | { t: 'call'; call: Omit<HelpCall, 'state' | 'goingAt' | 'doneAt'> }
  /** HQ is on the way to a call, or it is over. `at` as in BoutResult. */
  | { t: 'callState'; id: string; state: Exclude<CallState, 'open'>; at: number }
  /** HQ posts a notice, or changes one. */
  | { t: 'notice'; notice: Notice }
  | { t: 'noticeRemoved'; id: string }
  /** The organiser's checklist, as a whole (items added, changed, removed or moved). */
  | { t: 'checklist'; items: CheckItem[] }
  /** One checklist item ticked off, or the tick taken back. */
  | { t: 'checked'; id: string; done: boolean }
  /** An accident or injury written down, or corrected. */
  | { t: 'incident'; incident: Incident }
  | { t: 'incidentRemoved'; id: string }
  /** Who does what on the day, as a whole. */
  | { t: 'roster'; duties: Duty[] }
  /** A day's reception split over desks (null: one desk). */
  | { t: 'desks'; dayId: string; plan: DeskPlan | null }
  /** A category's random weigh-in drawn (or drawn again, before anyone is weighed); null takes it back. */
  | { t: 'randomDraw'; categoryId: string; draw: RandomDraw | null }
  /** A drawn contestant's random weigh-in: their weight, or that they did not come; both null/false clears it. */
  | { t: 'randomWeight'; entryId: string; kg: number | null; absent: boolean; at: number };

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
  /** Day id -> its plan. */
  plans: Record<string, Plan>;
  /** Day id -> its published timetable. */
  published: Record<string, Publication>;
  /** Category id -> bout name -> its result. */
  results: Record<string, Record<string, BoutResult>>;
  /** Category id -> entry id -> poomsae score (categories ranked by score). */
  scores: Record<string, Record<string, PoomsaeScore>>;
  /** Category id -> bout name -> entry id -> when they came to the waiting area for it. */
  arrivals: Record<string, Record<string, Record<string, number>>>;
  /** The certificate layout, once one is saved. */
  certificate: CertLayout | null;
  /** Day id -> athlete id -> when they came to reception, and their weight. */
  checkins: Record<string, Record<string, CheckIn>>;
  /** Category id -> when its medals were handed out. */
  awarded: Record<string, number>;
  /** Calls from staff devices to HQ, oldest first. */
  calls: HelpCall[];
  /** HQ's notices in force, oldest first. */
  notices: Notice[];
  /** The organiser's checklist; null until it is first saved (the page shows the app's own list). */
  checklist: CheckItem[] | null;
  /** Accidents and injuries, as HQ wrote them down. Never sent beyond HQ. */
  incidents: Incident[];
  /** Who does what on the day. */
  roster: Duty[];
  /** Day id -> how its reception is split over desks (none: one desk). */
  desks: Record<string, DeskPlan>;
  /** Category id -> its random weigh-in draw (WT Article 9.2). */
  random: Record<string, RandomDraw>;
  /** Entry id -> their random weigh-in. */
  randomKg: Record<string, RandomWeight>;
}

export function initialState(): State {
  return { settings: { ...DEFAULT_SETTINGS, bout: { ...DEFAULT_SETTINGS.bout } }, days: [defaultDay()], athletes: [], entries: [], categories: [], assigned: {}, seeds: {}, draws: {}, plans: {}, published: {}, results: {}, scores: {}, arrivals: {}, certificate: null, checkins: {}, awarded: {}, calls: [], notices: [], checklist: null, incidents: [], roster: [], desks: {}, random: {}, randomKg: {} };
}

/** Why an action was refused. `problems` lists the fields at fault, when there are any. */
export interface Refusal { code: 'invalid' | 'unknown' | 'notFound'; problems?: Problem[]; detail?: string[] }

const invalid = (detail: string[]): Refusal => ({ code: 'invalid', detail });

export function check(s: State, a: Action): Refusal | null {
  switch (a?.t) {
    case 'settings': {
      // Settings written before a field existed take its default.
      const problems = checkSettings({ ...DEFAULT_SETTINGS, ...a.settings });
      // Switching to one event leaves no room for a fixed poomsae/kyorugi split.
      if (!problems.length) problems.push(...checkDays(s.days, a.settings?.events).filter(p => p.field.endsWith('poomsaeCourts')));
      return problems.length ? { code: 'invalid', problems } : null;
    }
    case 'certificate': {
      const p = checkCertificate(a.layout);
      return p.length ? invalid(p) : null;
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
      if (!s.athletes.some(x => x.id === a.id)) return { code: 'notFound' };
      return s.entries.some(e => e.athleteIds.includes(a.id) && inResults(s, e.id)) ? invalid(['hasResults']) : null;
    case 'entry': {
      if (s.athletes.some(x => x.id === a.entry?.id)) return invalid(['id']);
      const p = checkEntry(a.entry, new Map(s.athletes.map(x => [x.id, x])), s.entries);
      if (p.length) return invalid(p);
      // An entry with results keeps its event and type, and leaves by a result (as with 'withdrawn').
      const old = s.entries.find(e => e.id === a.entry.id);
      if (old && inResults(s, old.id) && ((a.entry.withdrawn && !old.withdrawn) || a.entry.event !== old.event || a.entry.type !== old.type)) return invalid(['hasResults']);
      return null;
    }
    case 'entryRemoved':
      if (!s.entries.some(x => x.id === a.id)) return { code: 'notFound' };
      return inResults(s, a.id) ? invalid(['hasResults']) : null;
    case 'withdrawn':
      if (typeof a.withdrawn !== 'boolean') return invalid(['format']);
      if (!s.entries.some(x => x.id === a.entryId)) return { code: 'notFound' };
      // Once an entry has a result, leaving is a result (wdr / wo), not a withdrawal that rewrites the bracket.
      return a.withdrawn && inResults(s, a.entryId) ? invalid(['hasResults']) : null;
    case 'category': {
      const p = checkCategory(a.category, s.categories, s.days);
      if (p.length) return invalid(p);
      const old = s.categories.find(c => c.id === a.category.id);
      if (old && hasResults(s, old.id) && (old.format !== a.category.format || old.event !== a.category.event || old.type !== a.category.type)) return invalid(['hasResults']);
      return null;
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
      if (!s.categories.some(c => c.id === a.id)) return { code: 'notFound' };
      return hasResults(s, a.id) ? invalid(['hasResults']) : null;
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
        if (cid !== (s.assigned[eid] ?? null) && inResults(s, eid)) return invalid([`hasResults:${eid}`]);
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
      if (hasResults(s, from.id) || hasResults(s, into.id)) return invalid(['hasResults']);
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
      if (hasResults(s, c.id)) return invalid(['hasResults']);
      const members = new Set(Object.keys(s.assigned).filter(id => s.assigned[id] === c.id));
      const problems = checkDraw(a.draw, c, members);
      return problems.length ? invalid(problems) : null;
    }
    case 'drawLocked':
      if (!s.draws[a.categoryId]) return { code: 'notFound' };
      if (typeof a.locked !== 'boolean') return invalid(['format']);
      return !a.locked && hasResults(s, a.categoryId) ? invalid(['hasResults']) : null;
    case 'result': {
      const why = checkResult(s, a.categoryId, a.bout, a.result);
      return why === 'category' || why === 'bout' ? { code: 'notFound' } : why ? invalid([why]) : null;
    }
    case 'resultRemoved': {
      const why = checkResult(s, a.categoryId, a.bout, null);
      return why === 'category' || why === 'bout' || why === 'notFound' ? { code: 'notFound' } : why ? invalid([why]) : null;
    }
    case 'score': {
      const why = checkScore(s, a.categoryId, a.entryId, a.score, a.at, a.tb);
      return why === 'category' || why === 'notFound' ? { code: 'notFound' } : why ? invalid([why]) : null;
    }
    case 'call': {
      const why = checkCall(s, a.call);
      return why ? invalid([why]) : null;
    }
    case 'callState': {
      const why = checkCallState(s, a.id, a.state, a.at);
      return why === 'notFound' ? { code: 'notFound' } : why ? invalid([why]) : null;
    }
    case 'notice': {
      const why = checkNotice(s, a.notice);
      return why ? invalid([why]) : null;
    }
    case 'noticeRemoved':
      return s.notices.some(n => n.id === a.id) ? null : { code: 'notFound' };
    case 'checklist': {
      const why = checkChecklist(a.items);
      return why ? invalid([why]) : null;
    }
    case 'incident': {
      const why = checkIncident(s, a.incident);
      return why ? invalid([why]) : null;
    }
    case 'incidentRemoved':
      return s.incidents.some(x => x.id === a.id) ? null : { code: 'notFound' };
    case 'roster': {
      const why = checkRoster(s, a.duties);
      return why ? invalid([why]) : null;
    }
    case 'randomDraw': {
      if (a.draw === null) {
        if (!s.random[a.categoryId]) return { code: 'notFound' };
        return randomStarted(s, a.categoryId) ? invalid(['weighed']) : null;
      }
      const why = checkRandomDraw(s, a.categoryId, a.draw);
      return why === 'notFound' ? { code: 'notFound' } : why ? invalid([why]) : null;
    }
    case 'randomWeight': {
      const why = checkRandomWeight(s, a.entryId, a.kg, a.absent, a.at);
      return why === 'notFound' ? { code: 'notFound' } : why ? invalid([why]) : null;
    }
    case 'desks': {
      const why = checkDesks(s, a.dayId, a.plan);
      return why === 'day' ? { code: 'notFound' } : why ? invalid([why]) : null;
    }
    case 'checked': {
      const why = checkChecked(s, a.id, a.done);
      return why === 'notFound' ? { code: 'notFound' } : why ? invalid([why]) : null;
    }
    case 'awarded': {
      const why = checkAwarded(s, a.categoryId, a.done, a.at);
      return why === 'category' || why === 'notFound' ? { code: 'notFound' } : why ? invalid([why]) : null;
    }
    case 'checkin': {
      const why = checkCheckin(s, a.dayId, a.athleteId, a.here, a.at, a.kg, a.allow);
      return why === 'day' || why === 'athlete' || why === 'notFound' ? { code: 'notFound' } : why ? invalid([why]) : null;
    }
    case 'arrived': {
      const why = checkArrival(s, a.categoryId, a.bout, a.entryId, a.here, a.at);
      return why === 'category' || why === 'bout' || why === 'notFound' ? { code: 'notFound' } : why ? invalid([why]) : null;
    }
    case 'plan': {
      const day = s.days.find(d => d.id === a.dayId);
      if (!day) return { code: 'notFound' };
      const p = a.plan;
      if (!p || !['hand', 'auto'].includes(p.how) || !Array.isArray(p.courts) || p.courts.length !== day.courts
        || p.courts.some(c => !Array.isArray(c))) return invalid(['format']);
      const ids = p.courts.flat();
      if (new Set(ids).size !== ids.length) return invalid(['twice']);
      const first = s.days[0]?.id;
      if (ids.some(id => { const c = s.categories.find(x => x.id === id); return !c || (c.dayId || first) !== day.id; })) return invalid(['category']);
      return null;
    }
    case 'planRemoved':
      return s.plans[a.dayId] ? null : { code: 'notFound' };
    case 'publish': {
      const day = s.days.find(d => d.id === a.dayId);
      if (!day) return { code: 'notFound' };
      if (typeof a.at !== 'string' || !a.at || a.at.length > 40 || !a.times || typeof a.times !== 'object' || Array.isArray(a.times)) return invalid(['format']);
      const first = s.days[0]?.id;
      const ok = (x: PublishedTime) => !!x && Number.isInteger(x.court) && x.court >= 0 && x.court < day.courts
        && Number.isFinite(x.start) && Number.isFinite(x.end) && x.start >= 0 && x.end >= x.start && x.end < 7 * 86400
        && (x.final === undefined || (!!x.final && Number.isInteger(x.final.court) && x.final.court >= 0 && x.final.court < day.courts
          && Number.isFinite(x.final.start) && x.final.start >= x.start && x.final.start <= x.end));
      for (const [id, x] of Object.entries(a.times)) {
        const c = s.categories.find(y => y.id === id);
        if (!c || (c.dayId || first) !== day.id) return invalid(['category']);
        if (!ok(x)) return invalid(['time']);
      }
      if (a.nos !== undefined) {
        if (!a.nos || typeof a.nos !== 'object' || Array.isArray(a.nos) || Object.keys(a.nos).length > 20000) return invalid(['nos']);
        const seen = new Set<string>();
        for (const [k, v] of Object.entries(a.nos)) {
          if (k.length > 200 || !Array.isArray(v) || v.length !== 2 || !Number.isInteger(v[0]) || v[0] < 0 || v[0] >= day.courts
            || !Number.isInteger(v[1]) || v[1] < 1 || v[1] > 9999 || seen.has(`${v[0]}-${v[1]}`)) return invalid(['nos']);
          seen.add(`${v[0]}-${v[1]}`);
        }
      }
      return Object.keys(a.times).length ? null : invalid(['empty']);
    }
    case 'unpublish': {
      const p = s.published[a.dayId];
      return p && !p.off ? null : { code: 'notFound' };
    }
    case 'drawRemoved': {
      const d = s.draws[a.categoryId];
      if (!d) return { code: 'notFound' };
      return d.locked ? invalid(['locked']) : null;
    }
    default:
      return { code: 'unknown' };
  }
}

/** Whether an entry appears in a recorded result (as a side of a decided bout, or with a score). */
function inResults(s: State, entryId: string): boolean {
  const cid = s.assigned[entryId];
  if (!cid || !hasResults(s, cid)) return false;
  if (s.scores[cid]?.[entryId]) return true;
  return !!categoryBouts(s, cid)?.bouts.some(b => b.result && b.sides.includes(entryId));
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

  // Plans keep only their day's categories, one list per court (a removed court's categories come off).
  let plansChanged = false;
  const plans: Record<string, Plan> = {};
  const firstDay = out.days[0]?.id;
  const dayOfCat = new Map(out.categories.map(c => [c.id, c.dayId || firstDay]));
  for (const [dayId, p] of Object.entries(out.plans)) {
    const day = out.days.find(d => d.id === dayId);
    if (!day) { plansChanged = true; continue; }
    const courts = Array.from({ length: day.courts }, (_, i) => (p.courts[i] ?? []).filter(id => dayOfCat.get(id) === dayId));
    const same = courts.length === p.courts.length && courts.every((c, i) => c.length === p.courts[i].length);
    if (same) plans[dayId] = p; else { plansChanged = true; plans[dayId] = { ...p, courts }; }
  }
  if (plansChanged) out = { ...out, plans };
  // Results go with their category.
  if ([out.results, out.scores, out.arrivals, out.awarded].some(r => Object.keys(r).some(id => !cs.has(id)))) {
    const keep = <V>(r: Record<string, V>) => Object.fromEntries(Object.entries(r).filter(([id]) => cs.has(id)));
    out = { ...out, results: keep(out.results), scores: keep(out.scores), arrivals: keep(out.arrivals), awarded: keep(out.awarded) };
  }
  // Reception records go with their day and their athlete.
  const athleteIds = new Set(out.athletes.map(a => a.id));
  if (Object.entries(out.checkins).some(([d, r]) => !dayIds.has(d) || Object.keys(r).some(id => !athleteIds.has(id)))) {
    const checkins: State['checkins'] = {};
    for (const [d, r] of Object.entries(out.checkins)) {
      if (!dayIds.has(d)) continue;
      const kept = Object.fromEntries(Object.entries(r).filter(([id]) => athleteIds.has(id)));
      if (Object.keys(kept).length) checkins[d] = kept;
    }
    out = { ...out, checkins };
  }
  // An accident record is never lost: a removed day's go to the first day, a removed athlete's keep the name.
  if (out.incidents.some(x => !dayIds.has(x.dayId) || (x.athleteId && !athleteIds.has(x.athleteId)))) {
    out = { ...out, incidents: out.incidents.map(x => ({ ...x, dayId: dayIds.has(x.dayId) ? x.dayId : out.days[0].id, athleteId: x.athleteId && !athleteIds.has(x.athleteId) ? '' : x.athleteId })) };
  }
  // A helper on a removed day is kept, for every day.
  if (out.roster.some(d => d.dayId && !dayIds.has(d.dayId))) {
    out = { ...out, roster: out.roster.map(d => (d.dayId && !dayIds.has(d.dayId) ? { ...d, dayId: '' } : d)) };
  }
  // A removed day takes its reception desks.
  if (Object.keys(out.desks).some(id => !dayIds.has(id))) {
    out = { ...out, desks: Object.fromEntries(Object.entries(out.desks).filter(([id]) => dayIds.has(id))) };
  }
  // A removed category takes its random weigh-in; a weight stays only while its contestant is drawn.
  if (Object.keys(out.random).some(id => !cs.has(id))) {
    out = { ...out, random: Object.fromEntries(Object.entries(out.random).filter(([id]) => cs.has(id))) };
  }
  if (Object.keys(out.randomKg).length) {
    const drawn = new Set(Object.values(out.random).flatMap(d => d.picked));
    if (Object.keys(out.randomKg).some(id => !drawn.has(id))) out = { ...out, randomKg: Object.fromEntries(Object.entries(out.randomKg).filter(([id]) => drawn.has(id))) };
  }
  // A publication is a snapshot and keeps categories that have since gone; only a removed day takes it.
  if (Object.keys(out.published).some(id => !dayIds.has(id))) {
    out = { ...out, published: Object.fromEntries(Object.entries(out.published).filter(([id]) => dayIds.has(id))) };
  }
  return out;
}

export function apply(s: State, a: Action): State {
  return tidy(applyRaw(s, a));
}

function applyRaw(s: State, a: Action): State {
  switch (a.t) {
    case 'settings': return { ...s, settings: { ...DEFAULT_SETTINGS, ...a.settings } };
    case 'days': return { ...s, days: a.days };
    case 'certificate': return { ...s, certificate: a.layout };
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
    case 'plan': return { ...s, plans: { ...s.plans, [a.dayId]: a.plan } };
    case 'planRemoved': {
      const plans = { ...s.plans };
      delete plans[a.dayId];
      return { ...s, plans };
    }
    case 'publish': {
      const version = (s.published[a.dayId]?.version ?? 0) + 1;
      return { ...s, published: { ...s.published, [a.dayId]: { at: a.at, version, times: a.times, ...(a.nos ? { nos: a.nos } : {}) } } };
    }
    case 'result':
      return { ...s, results: { ...s.results, [a.categoryId]: { ...s.results[a.categoryId], [a.bout]: a.result } } };
    case 'resultRemoved': {
      const r = { ...s.results[a.categoryId] };
      delete r[a.bout];
      const results = { ...s.results, [a.categoryId]: r };
      if (!Object.keys(r).length) delete results[a.categoryId];
      return { ...s, results };
    }
    case 'arrived': {
      const cat = { ...s.arrivals[a.categoryId] };
      const b = { ...cat[a.bout] };
      if (a.here) b[a.entryId] = a.at; else delete b[a.entryId];
      if (Object.keys(b).length) cat[a.bout] = b; else delete cat[a.bout];
      const arrivals = { ...s.arrivals, [a.categoryId]: cat };
      if (!Object.keys(cat).length) delete arrivals[a.categoryId];
      return { ...s, arrivals };
    }
    case 'call': {
      const c = a.call;
      return { ...s, calls: addCall(s.calls, { id: c.id, at: c.at, from: c.from, kind: c.kind, text: c.text.trim(), state: 'open' }) };
    }
    case 'callState':
      return { ...s, calls: s.calls.map(c => (c.id !== a.id ? c : a.state === 'going' ? { ...c, state: 'going', goingAt: a.at } : { ...c, state: 'done', doneAt: a.at })) };
    case 'notice': {
      const n = { ...a.notice, text: a.notice.text.trim() };
      return { ...s, notices: s.notices.some(x => x.id === n.id) ? s.notices.map(x => (x.id === n.id ? n : x)) : [...s.notices, n] };
    }
    case 'noticeRemoved':
      return { ...s, notices: s.notices.filter(n => n.id !== a.id) };
    case 'checklist':
      return { ...s, checklist: a.items.map(x => ({ id: x.id, phase: x.phase, text: x.text.trim(), done: x.done })) };
    case 'incident': {
      // The number is the server's: kept once given, else the next one (records from before 0.6 get one when next saved).
      const old = s.incidents.find(y => y.id === a.incident.id);
      const x = { ...tidyIncident(a.incident), no: old?.no ?? nextIncidentNo(s.incidents) };
      return { ...s, incidents: old ? s.incidents.map(y => (y.id === x.id ? x : y)) : [...s.incidents, x] };
    }
    case 'incidentRemoved':
      return { ...s, incidents: s.incidents.filter(x => x.id !== a.id) };
    case 'roster':
      return { ...s, roster: a.duties.map(tidyDuty) };
    case 'randomDraw': {
      const random = { ...s.random };
      if (a.draw) random[a.categoryId] = { at: a.draw.at, rule: a.draw.rule, pool: [...a.draw.pool], picked: [...a.draw.picked] };
      else delete random[a.categoryId];
      return { ...s, random };
    }
    case 'randomWeight': {
      const randomKg = { ...s.randomKg };
      if (a.kg === null && !a.absent) delete randomKg[a.entryId];
      else randomKg[a.entryId] = { at: a.at, ...(a.kg !== null ? { kg: a.kg } : { absent: true as const }) };
      return { ...s, randomKg };
    }
    case 'desks': {
      const desks = { ...s.desks };
      if (a.plan) desks[a.dayId] = { by: a.plan.by, count: a.plan.count, of: { ...a.plan.of } }; else delete desks[a.dayId];
      return { ...s, desks };
    }
    case 'checked':
      return { ...s, checklist: s.checklist!.map(x => (x.id === a.id ? { ...x, done: a.done } : x)) };
    case 'awarded': {
      const awarded = { ...s.awarded };
      if (a.done) awarded[a.categoryId] = a.at; else delete awarded[a.categoryId];
      return { ...s, awarded };
    }
    case 'checkin': {
      const day = { ...s.checkins[a.dayId] };
      if (!a.here) delete day[a.athleteId];
      else {
        const prev = day[a.athleteId];
        const kg = a.kg === undefined ? prev?.kg : a.kg ?? undefined;
        const allowed = a.allow !== undefined ? a.allow : a.kg === undefined && !!prev?.allowed;
        day[a.athleteId] = { at: prev?.at ?? a.at, ...(kg !== undefined ? { kg } : {}), ...(allowed ? { allowed: true as const } : {}) };
      }
      const checkins = { ...s.checkins, [a.dayId]: day };
      if (!Object.keys(day).length) delete checkins[a.dayId];
      return { ...s, checkins };
    }
    case 'score': {
      const r = { ...s.scores[a.categoryId] };
      if (a.score === null) delete r[a.entryId]; else r[a.entryId] = { score: a.score, at: a.at, ...(a.tb !== undefined ? { tb: a.tb } : {}) };
      const scores = { ...s.scores, [a.categoryId]: r };
      if (!Object.keys(r).length) delete scores[a.categoryId];
      return { ...s, scores };
    }
    case 'unpublish':
      return { ...s, published: { ...s.published, [a.dayId]: { ...s.published[a.dayId], off: true } } };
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
