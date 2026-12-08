// Results: who won each bout and how, the poomsae scores, and what follows from them (who meets whom
// next, and the places). Only the results are recorded; the rest is worked out from them and the draw.
//
// A bout is named by its place in the category, so the name stays the same whatever the timetable does:
//   bracket   "r2m3"  (round 2, the 3rd bout of that round, counted over the whole bracket)
//   third     "third"
//   round robin "rr:<entry>:<entry>" (the two entry ids, sorted)
import { boutKey, buildModel, dayOf, type BoutLabel, type Feed, type Model, type Task } from './schedule.ts';
export { boutKey };
import type { State } from './state.ts';

/**
 * How a bout was decided (WT terms). pts: on points or rounds; gdp: golden point; sup: superiority
 * (the referees' decision); rsc: referee stops the contest; pun: by penalties; wdr: the opponent withdrew;
 * dsq: the opponent was disqualified; wo: walkover (the opponent did not come). Poomsae bouts use pts.
 */
export const METHODS = ['pts', 'gdp', 'sup', 'rsc', 'pun', 'wdr', 'dsq', 'wo'] as const;
export type Method = (typeof METHODS)[number];

export interface BoutResult {
  /** The winning entry. */
  winner: string;
  method: Method;
  /** As the court gives it, e.g. "2-1" or "8.12-7.95". */
  score?: string;
  /** When it ended: seconds from midnight on the category's day. */
  at: number;
}

/**
 * A poomsae score. `tb` breaks a tie on the score: it comes from Poomsae Scoring, which settles level
 * scores by the WT tie-breaks (and a re-performance) and sends its own place for them. Lower is better.
 */
export interface PoomsaeScore { score: number; at: number; tb?: number }

/** Whether score `a` places above score `b`: higher score, or the same score with a better tie place. */
export const scoreAbove = (a: PoomsaeScore, b: PoomsaeScore) =>
  a.score > b.score || (a.score === b.score && a.tb !== undefined && b.tb !== undefined && a.tb < b.tb);

export const MAX_SCORE_TEXT = 20;

/** A bout of a category with its sides worked out from the results so far. */
export interface CatBout {
  key: string;
  task: Task;
  label: BoutLabel;
  /** Upper (blue) and lower (red) side: the entry, or null while not known. */
  sides: (string | null)[];
  result?: BoutResult;
  /** Bouts that take this one's winner or loser. */
  next: string[];
}

/** A category's bouts, from its draw and the results; null when it has no bouts (no draw, or under two entries). */
export function categoryBouts(s: State, catId: string, M0?: Model): { M: Model; bouts: CatBout[] } | null {
  const c = s.categories.find(x => x.id === catId);
  if (!c) return null;
  const M = M0 ?? buildModel(s, dayOf(c, s));
  const d = M.index.get(catId);
  if (d === undefined) return null;
  const res = s.results[catId] ?? {};
  const tasks = M.divTasks[d].map(i => M.tasks[i]);
  const byTask = new Map<number, CatBout>();
  const out: CatBout[] = [];
  const sideOf = (f: Feed): string | null => {
    if (f.k === 'entry') return f.id;
    if (f.k === 'tbd') return null;
    const b = byTask.get(f.task);
    if (!b?.result) return null;
    if (f.k === 'win') return b.result.winner;
    return b.sides.find(x => x !== null && x !== b.result!.winner) ?? null;
  };
  // Tasks come in round order (a third-place bout after its semi-finals), so feeds are known first.
  for (const t of tasks) {
    const key = boutKey(t);
    const b: CatBout = { key, task: t, label: t.label, sides: t.feeds.map(sideOf), result: res[key], next: [] };
    for (const f of t.feeds) if (f.k === 'win' || f.k === 'lose') byTask.get(f.task)?.next.push(key);
    byTask.set(t.id, b);
    out.push(b);
  }
  return { M, bouts: out };
}

export interface Place { entryId: string; place: number }

/**
 * The places decided so far. Bracket: final winner 1, loser 2; third place 3 and 4 with a third-place
 * bout, else both losing semi-finalists 3. Round robin (once every bout is in): most wins first; two
 * level on wins go by the bout between them; more stay level. Poomsae by score: highest first.
 */
export function placings(s: State, catId: string): Place[] {
  const c = s.categories.find(x => x.id === catId);
  if (!c) return [];
  if (c.format === 'score') {
    const sc = s.scores[catId] ?? {};
    const ids = Object.keys(sc).filter(id => s.assigned[id] === catId);
    ids.sort((a, b) => sc[b].score - sc[a].score || (sc[a].tb ?? 0) - (sc[b].tb ?? 0));
    return ids.map(id => ({ entryId: id, place: 1 + ids.filter(o => scoreAbove(sc[o], sc[id])).length }));
  }
  const cb = categoryBouts(s, catId);
  if (!cb) return [];
  const { bouts } = cb;
  if (c.format === 'roundRobin') {
    if (!bouts.length || bouts.some(b => !b.result)) return [];
    const ids = [...new Set(bouts.flatMap(b => b.sides).filter((x): x is string => !!x))];
    const wins = new Map(ids.map(id => [id, bouts.filter(b => b.result!.winner === id).length]));
    const beat = (a: string, b: string) => bouts.some(x => x.result!.winner === a && x.sides.includes(b));
    const ahead = (a: string, b: string) => {
      const wa = wins.get(a)!, wb = wins.get(b)!;
      if (wa !== wb) return wa > wb;
      const level = ids.filter(o => wins.get(o) === wa);
      return level.length === 2 && beat(a, b);
    };
    return ids.map(id => ({ entryId: id, place: 1 + ids.filter(o => o !== id && ahead(o, id)).length }))
      .sort((a, b) => a.place - b.place);
  }
  const out: Place[] = [];
  const loser = (b: CatBout) => b.sides.find(x => x !== null && x !== b.result!.winner) ?? null;
  const final = bouts.find(b => b.task.final && b.label.kind === 'bout');
  if (final?.result) {
    out.push({ entryId: final.result.winner, place: 1 });
    const l = loser(final);
    if (l) out.push({ entryId: l, place: 2 });
  }
  const third = bouts.find(b => b.label.kind === 'third');
  if (third) {
    if (third.result) {
      out.push({ entryId: third.result.winner, place: 3 });
      const l = loser(third);
      if (l) out.push({ entryId: l, place: 4 });
    }
  } else if (final && final.label.kind === 'bout') {
    const R = final.label.rounds;
    for (const b of bouts) if (b.label.kind === 'bout' && b.label.round === R - 1 && b.result) {
      const l = loser(b);
      if (l) out.push({ entryId: l, place: 3 });
    }
  }
  return out;
}

/** Whether a category is over: every bout has its result, or every performer their score. */
export function categoryDone(s: State, catId: string): boolean {
  const c = s.categories.find(x => x.id === catId);
  const d = s.draws[catId];
  if (!c || !d) return false;
  if (c.format === 'score') {
    const out = new Set(s.entries.filter(e => e.withdrawn).map(e => e.id));
    const ids = d.slots.filter((id): id is string => !!id && s.assigned[id] === catId && !out.has(id));
    return ids.length > 0 && ids.every(id => s.scores[catId]?.[id]);
  }
  const cb = categoryBouts(s, catId);
  return !!cb && cb.bouts.length > 0 && cb.bouts.every(b => b.result);
}

/** Whether a category has any result (then its draw and format stay as they are). */
export const hasResults = (s: State, catId: string) =>
  Object.keys(s.results[catId] ?? {}).length > 0 || Object.keys(s.scores[catId] ?? {}).length > 0;

/** Why a result cannot be recorded, or null. */
export function checkResult(s: State, catId: string, key: string, r: BoutResult | null): string | null {
  const c = s.categories.find(x => x.id === catId);
  if (!c) return 'category';
  if (c.format === 'score') return 'format';
  if (!s.draws[catId]?.locked) return 'notLocked';
  const cb = categoryBouts(s, catId);
  const b = cb?.bouts.find(x => x.key === key);
  if (!b) return 'bout';
  const old = b.result;
  // A result whose winner already went on cannot change winner or go (correct the later bout first).
  const later = b.next.some(k => cb!.bouts.find(x => x.key === k)?.result);
  if (r === null) return !old ? 'notFound' : later ? 'laterBout' : null;
  if (!r || typeof r.winner !== 'string' || !(METHODS as readonly string[]).includes(r.method)) return 'format';
  if (r.score !== undefined && (typeof r.score !== 'string' || r.score.length > MAX_SCORE_TEXT)) return 'score';
  if (!Number.isFinite(r.at) || r.at < 0 || r.at >= 7 * 86400) return 'at';
  if (b.sides.some(x => x === null)) return 'sidesUnknown';
  if (!b.sides.includes(r.winner)) return 'winner';
  if (old && old.winner !== r.winner && later) return 'laterBout';
  return null;
}

/** Why an arrival cannot be recorded, or null: the entry must be a known side of the bout (or perform in the group). */
export function checkArrival(s: State, catId: string, key: string, entryId: string, here: boolean, at: number): string | null {
  if (typeof here !== 'boolean') return 'format';
  if (!Number.isFinite(at) || at < 0 || at >= 7 * 86400) return 'at';
  const cb = categoryBouts(s, catId);
  if (!s.categories.some(c => c.id === catId)) return 'category';
  const b = cb?.bouts.find(x => x.key === key);
  if (!b) return 'bout';
  const inIt = b.label.kind === 'score'
    ? s.assigned[entryId] === catId && !!s.draws[catId]?.slots.includes(entryId)
    : b.sides.includes(entryId);
  if (!inIt) return 'entry';
  if (!here && !s.arrivals[catId]?.[key]?.[entryId]) return 'notFound';
  return null;
}

/** Why a poomsae score cannot be recorded, or null. Scores up to 100 with at most 3 decimals. */
export function checkScore(s: State, catId: string, entryId: string, score: number | null, at: number, tb?: number): string | null {
  const c = s.categories.find(x => x.id === catId);
  if (!c) return 'category';
  if (c.format !== 'score') return 'format';
  const d = s.draws[catId];
  if (!d?.locked) return 'notLocked';
  if (s.assigned[entryId] !== catId || !d.slots.includes(entryId)) return 'entry';
  if (score === null) return s.scores[catId]?.[entryId] ? null : 'notFound';
  if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 100 || Math.abs(score * 1000 - Math.round(score * 1000)) > 1e-6) return 'score';
  if (!Number.isFinite(at) || at < 0 || at >= 7 * 86400) return 'at';
  if (tb !== undefined && (!Number.isInteger(tb) || tb < 1 || tb > 1000)) return 'score';
  return null;
}
