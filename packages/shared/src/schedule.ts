// The timetable: which court takes each category, in what order, and the time every bout is expected.
//
// A plan is only the courts' lists of categories (`orders`). The times come from running the day
// forward (the list scheduler): whenever a court is free, it starts the bout that can begin soonest.
// The same plan always gives the same times, so a plan is all the record needs to keep; the automatic
// planner (simulated annealing, chosen by the benchmark as A2) only searches over plans.
//
// Rules the scheduler keeps:
//  - a bracket bout waits for the bouts that feed it, plus the rest time;
//  - in a round robin, a competitor's bouts are the rest time apart;
//  - two categories that share a competitor never run at the same time, with the cross time between
//    (the benchmark's "division" rule: coarse, but safe and easy to explain);
//  - a court runs at most `cap` categories at once;
//  - where the settings ask for it, a club's bouts on other courts at once are kept within its seconds
//    as far as the search can (a wish, weighed in the score, not a rule: see seconds.ts);
//  - with both events: poomsae first venue-wide, or first on each court, or mixed;
//  - nothing runs over the lunch break (a long poomsae group pauses for it instead);
//  - with finals on a main court, bracket finals (and third-place bouts) go there, not before the set time;
//  - once the day's timetable is published, no category starts before its published time (the Kodokan
//    rule 原則早めません: competitors plan around it), and the search avoids making them later or moving
//    them to another court.
// On the day, bouts with a result are fixed at the time they ended, a category that has started stays on
// its court, and (given the time now) what is left starts no earlier than now, at the pace seen so far.
// Times are seconds from midnight.
import { boutSeconds, minutesOf, type Day, type Settings } from './settings.ts';
import type { Category } from './categories.ts';
import type { PublishedTime, State } from './state.ts';
import { bracketSize, roundRobinRounds, roundsOf, seedOrder } from './draw.ts';
import { SECOND_GAP, SECOND_WEIGHT, secondsClash, secondsModel, type SecondsModel } from './seconds.ts';

export type CourtKind = 'K' | 'P' | 'KP';

/** What a bout is, for its label. */
export type BoutLabel =
  | { kind: 'bout'; round: number; rounds: number; match: number }
  | { kind: 'third' }
  | { kind: 'rr'; round: number; a: number; b: number }
  | { kind: 'score'; n: number };

/** Who comes into a bout from one side: an entry, the winner or loser of another bout, or not known yet. */
export type Feed = { k: 'entry'; id: string } | { k: 'win'; task: number } | { k: 'lose'; task: number } | { k: 'tbd' };

export interface Task {
  id: number;
  div: number;
  kind: 'K' | 'P';
  /** For ties: lower rounds first (a third-place bout is just before its final). */
  round: number;
  dur: number;
  /** [task, lag]: this task waits until that one has ended plus the lag. */
  deps: [number, number][];
  /** Entries in the bout (round robins only: their bouts keep the rest time apart). */
  entries: string[];
  /** A bracket's final or third-place bout: goes to the main court when finals are held together. */
  final: boolean;
  label: BoutLabel;
  /** The two sides of a bout, upper (blue) first; empty for a poomsae group. */
  feeds: Feed[];
}

export interface Division {
  catId: string;
  kind: 'K' | 'P';
  rr: boolean;
  /** Entries taking part. */
  n: number;
  /** No draw yet: the bouts are estimated from the number of entries. */
  estimated: boolean;
  work: number;
  /** Shortest time alone on a court. */
  alone: number;
  /** The category's place in the list: ties, and the order finals are held in. */
  rank: number;
}

export interface Model {
  dayId: string;
  courts: CourtKind[];
  tasks: Task[];
  divisions: Division[];
  /** Categories of the day that have nothing to schedule (fewer than two entries). */
  idle: string[];
  start: number;
  endTarget: number | null;
  rest: number; cross: number; sw: number; cap: number;
  order: Settings['order'];
  /** Lunch [from, to), or null. */
  lunch: [number, number] | null;
  /** Finals from this time on court `finalsCourt`, or null. */
  finalsFrom: number | null;
  finalsCourt: number;
  /** For each task, whether it waits for the finals on court `finalsCourt`. Poomsae finals do only when
   *  the events run in parallel: otherwise holding them back would hold back every kyorugi bout too. */
  detach: boolean[];
  /** Each division's published start and court, or -1 (not published, or no publication). */
  pubStart: number[];
  pubCourt: number[];
  /** Each division's published final time, or -1. A final on the main court never starts before it. */
  pubFinal: number[];
  /** On the day: when each task ended (from its result), or -1 while it has not. */
  done: number[];
  /** The time now, or -1: what is left starts no earlier. */
  now: number;
  /** How long bouts have been taking against the plan (1 = as planned), and from how many; the times of
   *  what is left are scaled by it. Only with `now`. */
  pace: Pace;
  /** Where clubs may be in each bout, when the settings ask the timetable to mind seconds; else null. */
  seconds: SecondsModel | null;
  // derived
  divTasks: number[][];
  succ: [number, number][][];
  conflicts: number[][];
  eligible: number[][];
  index: Map<string, number>;
}

const INF = 2 ** 30;
/** A poomsae group longer than this pauses for lunch instead of waiting until after it. */
const LONG = 30 * 60;

export const dayOf = (c: Category, s: State) => c.dayId || s.days[0]?.id;

/** The kind of each court on a day. */
export function courtKinds(day: Day, s: Settings): CourtKind[] {
  const all: CourtKind = s.events === 'K' ? 'K' : s.events === 'P' ? 'P' : 'KP';
  return Array.from({ length: day.courts }, (_, i) =>
    all !== 'KP' || day.poomsaeCourts <= 0 ? all : i < day.poomsaeCourts ? 'P' : 'K');
}

/** The name of a bout in its category, as results are kept: "r2m3" (round 2, bout 3), "third",
 *  "rr:<entry>:<entry>" (round robin, sorted), "score" (poomsae by score). It stays the same whatever the
 *  timetable does. */
export function boutKey(t: Pick<Task, 'label' | 'entries'>): string {
  const l = t.label;
  if (l.kind === 'bout') return `r${l.round}m${l.match}`;
  if (l.kind === 'third') return 'third';
  if (l.kind === 'rr') return `rr:${[...t.entries].sort().join(':')}`;
  return 'score';
}

/**
 * The bouts of every category held on a day, and the rules of that day. With `live`, the times are for
 * the day in progress: what is left starts no earlier than `today.now`, at the pace of the bouts so far.
 */
export function buildModel(s: State, dayId: string, today?: { now: number }): Model {
  const day = s.days.find(d => d.id === dayId) ?? s.days[0];
  const set = s.settings;
  const courts = courtKinds(day, set);
  const tasks: Task[] = [];
  const divisions: Division[] = [];
  const idle: string[] = [];
  const members = new Map<string, string[]>();
  for (const e of s.entries) {
    const c = s.assigned[e.id];
    if (c && !e.withdrawn) members.set(c, [...(members.get(c) ?? []), e.id]);
  }
  const per = set.poomsaeSec, rest = set.restMin * 60;
  s.categories.forEach((c, rank) => {
    if (dayOf(c, s) !== day.id) return;
    const ids = members.get(c.id) ?? [];
    const draw = s.draws[c.id];
    const n = ids.length;
    if (n < 2) { idle.push(c.id); return; }
    const div = divisions.length;
    const dur = c.event === 'K' ? boutSeconds(c.bout ?? set.bout) : per;
    const first = tasks.length;
    const push = (t: Omit<Task, 'id' | 'div' | 'kind'>) => { tasks.push({ ...t, id: tasks.length, div, kind: c.event }); return tasks.length - 1; };

    if (c.format === 'score') {
      push({ round: 1, dur: n * per, deps: [], entries: [], final: false, label: { kind: 'score', n }, feeds: [] });
    } else if (c.format === 'roundRobin') {
      const order = draw ? draw.slots.filter((x): x is string => !!x && ids.includes(x)) : ids;
      const list = order.length >= 2 ? order : ids;
      roundRobinRounds(list.length).forEach((round, r) => round.forEach(([a, b]) =>
        push({ round: r + 1, dur, deps: [], entries: [list[a], list[b]], final: false, label: { kind: 'rr', round: r + 1, a: a + 1, b: b + 1 }, feeds: [{ k: 'entry', id: list[a] }, { k: 'entry', id: list[b] }] })));
    } else {
      // A bracket: who is in round one comes from the draw, or (before the draw) from the seeding ranks.
      const size = draw?.format === 'bracket' ? draw.slots.length : bracketSize(n);
      // A place whose entry has withdrawn is a walkover: no bout, like a bye.
      const inDraw = (x: string | null) => x !== null && ids.includes(x);
      const ranks = seedOrder(size);
      const R = roundsOf(size);
      let level: { task: number | null; present: boolean; entry: string | null }[] = Array.from({ length: size }, (_, i) => {
        const slot = draw?.format === 'bracket' ? draw.slots[i] : null;
        return { task: null, present: draw?.format === 'bracket' ? inDraw(slot) : ranks[i] <= n, entry: slot !== null && inDraw(slot) ? slot : null };
      });
      const feed = (x: (typeof level)[number]): Feed => (x.task !== null ? { k: 'win', task: x.task } : x.entry ? { k: 'entry', id: x.entry } : { k: 'tbd' });
      const levels = [level];
      for (let r = 1; r <= R; r++) {
        const next: typeof level = [];
        for (let m = 0; m < level.length; m += 2) {
          const a = level[m], b = level[m + 1];
          if (a.present && b.present) {
            const deps = [a.task, b.task].filter((x): x is number => x !== null).map(x => [x, rest] as [number, number]);
            const t = push({ round: r, dur, deps, entries: [], final: r === R, label: { kind: 'bout', round: r, rounds: R, match: m / 2 + 1 }, feeds: [feed(a), feed(b)] });
            next.push({ task: t, present: true, entry: null });
          } else next.push(a.present ? a : b);
        }
        level = next;
        levels.push(level);
      }
      // A third-place bout needs both semi-finals to be real bouts.
      if (set.thirdPlace && R >= 2) {
        const semis = levels[R - 1].map(x => x.task);
        if (semis.every(x => x !== null && tasks[x].round === R - 1)) {
          push({ round: R - 0.5, dur, deps: semis.map(x => [x!, rest]), entries: [], final: true, label: { kind: 'third' }, feeds: semis.map(x => ({ k: 'lose', task: x! }) as Feed) });
        }
      }
    }
    const mine = tasks.slice(first);
    const work = mine.reduce((a, t) => a + t.dur, 0);
    divisions.push({ catId: c.id, kind: c.event, rr: c.format === 'roundRobin', n, estimated: !draw, work, alone: alone(mine, work, rest, c.format === 'roundRobin' && n === 3), rank });
  });

  // Categories that share a competitor (athletes, so a pair and a single of the same person count).
  const athletesOf = new Map(s.entries.map(e => [e.id, e.athleteIds]));
  const byAthlete = new Map<string, number[]>();
  divisions.forEach((d, i) => {
    for (const eid of members.get(d.catId) ?? []) for (const a of athletesOf.get(eid) ?? []) {
      const l = byAthlete.get(a) ?? [];
      if (!l.includes(i)) l.push(i);
      byAthlete.set(a, l);
    }
  });
  const conf = divisions.map(() => new Set<number>());
  for (const ds of byAthlete.values()) for (const x of ds) for (const y of ds) if (x !== y) conf[x].add(y);

  const divTasks = divisions.map(() => [] as number[]);
  const succ = tasks.map(() => [] as [number, number][]);
  for (const t of tasks) { divTasks[t.div].push(t.id); for (const [j, lag] of t.deps) succ[j].push([t.id, lag]); }
  const eligible = divisions.map(d => courts.map((k, i) => (k.includes(d.kind) ? i : -1)).filter(i => i >= 0));
  const lunch: [number, number] | null = day.lunchStart ? [minutesOf(day.lunchStart) * 60, (minutesOf(day.lunchStart) + day.lunchMin) * 60] : null;
  const finalsCourt = Math.max(0, courts.findIndex(k => k.includes('K')));
  const order = set.events === 'KP' ? set.order : 'parallel';
  const finalsFrom = set.mainFinals ? minutesOf(set.mainFinalsFrom) * 60 : null;
  const pub = s.published[day.id];
  const live = pub && !pub.off ? pub.times : {};
  const pubStart = divisions.map(d => live[d.catId]?.start ?? -1);
  const pubCourt = divisions.map(d => live[d.catId]?.court ?? -1);
  const pubFinal = divisions.map(d => live[d.catId]?.final?.start ?? -1);
  const detach = tasks.map(t => finalsFrom !== null && t.final && courts[finalsCourt].includes(t.kind) && (t.kind === 'K' || order === 'parallel'));

  // The day so far: when each bout with a result ended (a poomsae group once every score is in).
  const done = tasks.map(t => {
    const catId = divisions[t.div].catId;
    if (t.label.kind === 'score') {
      const sc = s.scores[catId] ?? {};
      const ids = members.get(catId) ?? [];
      return ids.length && ids.every(id => sc[id]) ? Math.max(...ids.map(id => sc[id].at)) : -1;
    }
    return s.results[catId]?.[boutKey(t)]?.at ?? -1;
  });
  // A category that has started stays on the court it is on.
  const plan = s.plans[day.id];
  divisions.forEach((dv, d) => {
    if (!divTasks[d].some(i => done[i] >= 0)) return;
    const c = plan?.courts.findIndex(l => l.includes(dv.catId)) ?? -1;
    if (c >= 0 && eligible[d].includes(c)) eligible[d] = [c];
  });
  const M: Model = {
    dayId: day.id, courts, tasks, divisions, idle,
    start: minutesOf(day.start) * 60, endTarget: day.endTarget ? minutesOf(day.endTarget) * 60 : null,
    rest, cross: set.crossMin * 60, sw: set.switchMin * 60, cap: set.cap,
    order, lunch, finalsFrom, finalsCourt, detach, pubStart, pubCourt, pubFinal,
    done, now: today ? today.now : -1, pace: { K: 1, P: 1, nK: 0, nP: 0 },
    seconds: secondsModel(s, { tasks, divisions }, members),
    divTasks, succ, conflicts: conf.map(x => [...x]), eligible, index: new Map(divisions.map((d, i) => [d.catId, i])),
  };
  if (today && plan && done.some(x => x >= 0)) {
    M.pace = paceOf(M, toOrders(M, plan.courts));
    for (const t of tasks) if (done[t.id] < 0) t.dur = Math.round(t.dur * M.pace[t.kind]);
  }
  return M;
}

/** The pace per event (1 = as planned) and how many gaps between results it comes from. */
export interface Pace { K: number; P: number; nK: number; nP: number }

/** Least samples before the pace seen is used instead of the planned times. */
export const PACE_MIN_SAMPLES = 4;

/**
 * How long bouts have been taking against the plan, per event: on each court, the time between one
 * result and the next against the time between them in the plan (run with no results); the median of
 * those. Gaps far off (results entered together, or a break) are left out. 1 until there are enough;
 * kept within 0.7 to 1.5.
 */
function paceOf(M: Model, orders: number[][]): Pace {
  const ratios = paceRatios(M, orders);
  const med = (xs: number[]) => {
    if (xs.length < PACE_MIN_SAMPLES) return 1;
    return Math.min(1.5, Math.max(0.7, median(xs)));
  };
  return { K: med(ratios.K), P: med(ratios.P), nK: ratios.K.length, nP: ratios.P.length };
}

/** The middle value, to two places (1 for none). */
function median(xs: number[]): number {
  if (!xs.length) return 1;
  const v = [...xs].sort((a, b) => a - b);
  const m = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  return Math.round(m * 100) / 100;
}

/**
 * The pace a tournament kept over all its days with a plan and results (for the next one's times): per
 * event, the median gap against the plan as above, not kept within bounds, and how many gaps.
 */
export function measuredPace(s: State): Pace {
  const all: Record<'K' | 'P', number[]> = { K: [], P: [] };
  for (const d of s.days) {
    const plan = s.plans[d.id];
    if (!plan) continue;
    const M = buildModel(s, d.id);
    if (!M.done.some(x => x >= 0)) continue;
    const r = paceRatios(M, toOrders(M, plan.courts));
    all.K.push(...r.K);
    all.P.push(...r.P);
  }
  return { K: median(all.K), P: median(all.P), nK: all.K.length, nP: all.P.length };
}

/** Each gap between results on a court against the same gap in the plan, per event. */
function paceRatios(M: Model, orders: number[][]): Record<'K' | 'P', number[]> {
  const { tasks, done } = M;
  const base = decode({ ...M, done: done.map(() => -1), now: -1 }, orders);
  const byCourt = new Map<number, Task[]>();
  for (const t of tasks) {
    const c = base.court[t.id];
    if (done[t.id] >= 0 && c >= 0) byCourt.set(c, [...(byCourt.get(c) ?? []), t]);
  }
  const ratios: Record<'K' | 'P', number[]> = { K: [], P: [] };
  for (const ts of byCourt.values()) {
    ts.sort((a, b) => done[a.id] - done[b.id]);
    for (let i = 1; i < ts.length; i++) {
      const planned = base.end[ts[i].id] - base.end[ts[i - 1].id];
      if (planned <= 0) continue;
      const r = (done[ts[i].id] - done[ts[i - 1].id]) / planned;
      if (r >= 0.3 && r <= 3) ratios[ts[i].kind].push(r);
    }
  }
  return ratios;
}

/** The least time a category takes alone on a court (from the benchmark). */
function alone(ts: Task[], work: number, rest: number, rr3: boolean): number {
  if (!ts.length) return 0;
  if (ts[0].label.kind === 'score') return work;
  if (ts[0].label.kind === 'rr') return rr3 ? work + 2 * rest : work;
  const rounds = Math.max(...ts.map(t => Math.ceil(t.round)));
  if (rounds < 2) return work;
  return Math.max(work + rest, rounds * ts[0].dur + (rounds - 1) * rest);
}

export interface Schedule {
  /** Start and end of each task, and its court. -1 when it could not be placed. */
  start: number[];
  end: number[];
  court: number[];
  /** Court of each division (where its bouts run, finals aside). */
  courtOf: number[];
  divStart: number[];
  divEnd: number[];
  courtEnd: number[];
  end_: number;
  /** Divisions in the plan that could not run at all (a court that does not take their event). */
  stuck: number[];
}

/** Runs the day for a plan: `orders[c]` lists the divisions court c opens, in order. */
export function decode(M: Model, orders: number[][]): Schedule {
  const { tasks, divisions, divTasks, succ, conflicts, rest, cross, sw, cap, order } = M;
  const T = tasks.length, D = divisions.length, C = M.courts.length;
  const start = new Array<number>(T).fill(-1), end = new Array<number>(T).fill(-1), court = new Array<number>(T).fill(-1);
  const readyAt = new Array<number>(T).fill(M.start);
  const depLeft = tasks.map(t => t.deps.length);
  const courtOf = new Array<number>(D).fill(-1), idxOf = new Array<number>(D).fill(0);
  orders.forEach((list, c) => list.forEach((d, i) => { if (d >= 0 && d < D && M.eligible[d].includes(c) && courtOf[d] < 0) { courtOf[d] = c; idxOf[d] = i; } }));
  const detached = (t: Task) => M.detach[t.id];
  const opened = new Array<boolean>(D).fill(false);
  const left = divTasks.map(ts => ts.length);
  const leftHere = divTasks.map(ts => ts.filter(t => !detached(tasks[t])).length);
  const divStart = new Array<number>(D).fill(-1), divEnd = new Array<number>(D).fill(-1);
  const ready: number[][] = divisions.map(() => []);
  const finalsReady: number[] = [];
  const enqueue = (t: number) => { if (start[t] < 0) (detached(tasks[t]) ? finalsReady : ready[tasks[t].div]).push(t); };
  for (const t of tasks) if (!t.deps.length && courtOf[t.div] >= 0) enqueue(t.id);
  const free = new Array<number>(C).fill(M.start);
  const ptr = new Array<number>(C).fill(0);
  const openList: number[][] = Array.from({ length: C }, () => []);
  let pLeft = 0, pEnd = -1;
  const pLeftOn = new Array<number>(C).fill(0), pEndOn = new Array<number>(C).fill(-1);
  for (const t of tasks) if (t.kind === 'P' && courtOf[t.div] >= 0) { pLeft++; pLeftOn[courtOf[t.div]]++; }
  const busy = new Map<string, [number, number][]>();   // round-robin entry -> bouts [s, e]
  // Where seconds count: the bout each court has on last, so a bout whose clubs are busy on another
  // court then can give way to one that can start just as soon.
  const S = M.seconds;
  const onCourt = new Array<number>(C).fill(-1);
  const clashAt = (t: number, c: number, s: number) => {
    if (!S) return 0;
    let x = 0;
    for (const a of S.at[t]) {
      let there = 0;
      for (let c2 = 0; c2 < C; c2++) {
        const r = onCourt[c2];
        if (c2 === c || r < 0 || end[r] + SECOND_GAP <= s) continue;
        for (const b of S.at[r]) if (b.club === a.club) there += b.w;
      }
      const over = there - (S.cap[a.club] - 1);
      if (over > 0) x += a.w * Math.min(1, over);
    }
    return x;
  };

  const lunchEnd = (s: number, dur: number) => {
    const L = M.lunch;
    return L && dur > LONG && s < L[1] && s + dur > L[0] ? s + dur + (L[1] - L[0]) : s + dur;
  };
  // On the day, results can come in out of the planned order (HQ ran a bout early). If then nothing can
  // start, the rules that make a category wait for others are let go for one bout rather than leaving
  // the rest of the day unplaced.
  let relaxed = false;
  function earliest(t: Task, c: number, base: number): number {
    let s = Math.max(base, readyAt[t.id]);
    const hold = !relaxed && !opened[t.div];   // a category already under way is not held back by the order of events
    if (!opened[t.div]) s = Math.max(s, M.pubStart[t.div]);   // not before the published time
    if (detached(t) && t.label.kind === 'bout') s = Math.max(s, M.pubFinal[t.div]);   // nor a main-court final
    if (detached(t) && M.finalsFrom !== null) s = Math.max(s, M.finalsFrom);
    if (t.kind === 'K') {
      if (order === 'poomsaeFirst') { if (pLeft > 0 && hold) return INF; if (pEnd >= 0 && !opened[t.div]) s = Math.max(s, pEnd + sw); }
      else if (order === 'courtByCourt') { if (pLeftOn[c] > 0 && hold) return INF; if (pEndOn[c] >= 0 && !opened[t.div]) s = Math.max(s, pEndOn[c] + sw); }
    }
    for (const e of conflicts[t.div]) {
      if (!opened[e]) continue;
      if (left[e] > 0) { if (!relaxed) return INF; continue; }   // the other category is still running
      s = Math.max(s, divEnd[e] + cross);
    }
    for (let prev = -1; prev !== s;) {
      prev = s;
      for (const en of t.entries) for (const [bs, be] of busy.get(en) ?? []) if (s < be + rest && s + t.dur + rest > bs) s = be + rest;
      const L = M.lunch;
      if (L && t.dur <= LONG && s < L[1] && s + t.dur > L[0]) s = L[1];
    }
    return s;
  }

  let makespan = M.start;
  const place = (bt: number, c: number, bs: number, e: number) => {
    const t = tasks[bt], d = t.div;
    start[bt] = bs; end[bt] = e; court[bt] = c; free[c] = Math.max(free[c], e);
    makespan = Math.max(makespan, e);
    if (!opened[d]) { opened[d] = true; divStart[d] = bs; if (leftHere[d] > 0) openList[courtOf[d]].push(d); }
    left[d]--; divEnd[d] = Math.max(divEnd[d], e);
    const q = detached(t) ? finalsReady : ready[d];
    const at = q.indexOf(bt);
    if (at >= 0) q.splice(at, 1);
    if (!detached(t)) {
      leftHere[d]--;
      if (leftHere[d] === 0) { const ol = openList[courtOf[d]]; const i = ol.indexOf(d); if (i >= 0) ol.splice(i, 1); }
    }
    for (const [u, lag] of succ[bt]) {
      readyAt[u] = Math.max(readyAt[u], e + lag);
      if (--depLeft[u] === 0) enqueue(u);
    }
    if (onCourt[c] < 0 || e >= end[onCourt[c]]) onCourt[c] = bt;
    if (t.kind === 'P') { pLeft--; pLeftOn[courtOf[d]]--; pEnd = Math.max(pEnd, e); pEndOn[courtOf[d]] = Math.max(pEndOn[courtOf[d]], e); }
    for (const en of t.entries) busy.set(en, [...(busy.get(en) ?? []), [bs, e]]);
  };
  // Bouts already fought: where they were, ending when they did (their start is a guess).
  let n0 = 0;
  for (const t of tasks) {
    const e = M.done[t.id];
    if (e < 0 || courtOf[t.div] < 0) continue;
    place(t.id, detached(t) ? M.finalsCourt : courtOf[t.div], Math.max(0, e - t.dur), e);
    n0++;
  }
  if (M.now >= 0) for (let c = 0; c < C; c++) free[c] = Math.max(free[c], M.now);
  const total = tasks.filter(t => courtOf[t.div] >= 0).length;
  for (let n = n0; n < total; n++) {
    let bt = -1, bs = INF, bc = -1, k1 = 0, kx = -1, k2 = 0, k3 = 0;
    const consider = (t: number, c: number, cont: number) => {
      const s = earliest(tasks[t], c, free[c]);
      if (s >= INF) return false;
      if (s > bs) return true;
      const a1 = cont, a2 = tasks[t].round, a3 = detached(tasks[t]) ? divisions[tasks[t].div].rank : idxOf[tasks[t].div];
      // The clash with other courts is worked out only to break a tie (-1: not worked out yet).
      let ax = -1;
      if (s === bs && a1 === k1 && S) {
        if (kx < 0) kx = clashAt(bt, bc, bs);
        ax = clashAt(t, c, s);
      }
      if (s < bs || a1 < k1 || (a1 === k1 && (ax < kx || (ax === kx && (a2 < k2 || (a2 === k2 && a3 < k3)))))) { bt = t; bs = s; bc = c; k1 = a1; kx = ax; k2 = a2; k3 = a3; }
      return true;
    };
    for (let c = 0; c < C; c++) {
      for (const d of openList[c]) for (const t of ready[d]) consider(t, c, 0);
      if (c === M.finalsCourt) for (const t of finalsReady) consider(t, c, 0);
      if (openList[c].length < cap) {
        const list = orders[c] ?? [];
        while (ptr[c] < list.length && (opened[list[ptr[c]]] || courtOf[list[ptr[c]]] !== c)) ptr[c]++;
        for (let k = ptr[c]; k < list.length; k++) {
          const d = list[k];
          if (opened[d] || courtOf[d] !== c) continue;
          let any = false;
          for (const t of ready[d]) if (consider(t, c, 1)) any = true;
          if (any) break;
        }
      }
    }
    if (bt < 0 && n0 > 0 && !relaxed) { relaxed = true; n--; continue; }
    relaxed = false;
    if (bt < 0) break;                            // nothing can start: what is left stays unplaced
    place(bt, bc, bs, lunchEnd(bs, tasks[bt].dur));
  }
  const courtEnd = new Array<number>(C).fill(M.start);
  tasks.forEach((t, i) => { if (court[i] >= 0) courtEnd[court[i]] = Math.max(courtEnd[court[i]], end[i]); });
  const stuck = divisions.map((_, d) => d).filter(d => courtOf[d] >= 0 && start[divTasks[d][0]] < 0);
  return { start, end, court, courtOf, divStart, divEnd, courtEnd, end_: makespan, stuck };
}

/** Against the published timetable: a minute later counts half a minute of the day; another court, ten. */
export const LATE_WEIGHT = 0.5;
export const MOVE_COST = 600;

/** The final of a division (not the third-place bout), or -1. */
export const finalOf = (M: Model, d: number) => M.divTasks[d].find(i => M.tasks[i].final && M.tasks[i].label.kind === 'bout') ?? -1;

/** How far a schedule has moved from the published times (starts, courts, and finals). */
export function drift(M: Model, sch: Schedule) {
  let later = 0, moved = 0, changed = 0, maxLate = 0;
  M.divisions.forEach((_, d) => {
    if (M.pubStart[d] < 0 || sch.divStart[d] < 0) return;
    let late = Math.max(0, sch.divStart[d] - M.pubStart[d]);
    const f = finalOf(M, d);
    const fLate = M.pubFinal[d] >= 0 && f >= 0 && sch.start[f] >= 0 ? Math.max(0, sch.start[f] - M.pubFinal[d]) : 0;
    const mv = sch.courtOf[d] !== M.pubCourt[d];
    later += late + fLate; late = Math.max(late, fLate); maxLate = Math.max(maxLate, late);
    if (mv) moved++;
    if (mv || late >= 60) changed++;
  });
  return { later, moved, changed, maxLate };
}

/** How much uneven courts count against the day's end (see `balance`). */
export const BALANCE_WEIGHT = 0.02;
/** In `balance`, how much more a court's work counts than the time it finishes. */
const WORK_WEIGHT = 3;

/**
 * How unevenly the courts are used: for each court, the square of its time from the start of the day to
 * its last bout, plus `WORK_WEIGHT` times the square of its bouts' time; summed, over the courts and an
 * average court's work. It matters for the courts that do not set the day's end (the poomsae courts while
 * kyorugi runs later): without it, the search can leave one of them idle from the morning while the other,
 * and its referee team, work all day. Squares make two courts that share the work and finish together
 * cost less than one that does it all. The work counts more because a category that shares competitors
 * with another can be held until the afternoon wherever it goes, and then the finishing times alone would
 * have the other court do nothing. A court never gains by finishing later.
 */
export function balance(M: Model, sch: Schedule): number {
  const C = M.courts.length;
  if (!C) return 0;
  const unit = Math.max(3600, M.divisions.reduce((a, d) => a + d.work, 0) / C);
  const busy = new Array<number>(C).fill(0);
  M.tasks.forEach((t, i) => { if (sch.court[i] >= 0) busy[sch.court[i]] += t.dur; });
  let sq = 0;
  for (let c = 0; c < C; c++) sq += (sch.courtEnd[c] - M.start) ** 2 + WORK_WEIGHT * busy[c] ** 2;
  return sq / (C * unit);
}

/**
 * The number every search makes smaller: the day's length, then a little for categories left idle and
 * for courts used unevenly; once published, also the time categories start later than published
 * and the ones on another court; where seconds count, the time clubs are expected to be short of them.
 */
export function score(M: Model, sch: Schedule): number {
  let excess = 0, unplaced = 0;
  M.divisions.forEach((d, i) => {
    if (sch.divStart[i] < 0) { unplaced++; return; }
    excess += sch.divEnd[i] - sch.divStart[i] - d.work;
  });
  const dr = drift(M, sch);
  const sec = M.seconds ? SECOND_WEIGHT * secondsClash(M, sch).cost : 0;
  return sch.end_ + 0.1 * excess / Math.max(1, M.divisions.length) + BALANCE_WEIGHT * balance(M, sch)
    + unplaced * 1e7 + LATE_WEIGHT * dr.later + MOVE_COST * dr.moved + sec;
}

// ---------- plans ----------

/** Divisions to courts in the given order, each to the eligible court with the least work so far. */
export function spread(M: Model, divs: number[]): number[][] {
  const C = M.courts.length;
  const shared = M.order !== 'poomsaeFirst';
  const loadK = new Array<number>(C).fill(0), loadP = shared ? loadK : new Array<number>(C).fill(0);
  const orders: number[][] = Array.from({ length: C }, () => []);
  for (const d of divs) {
    const el = M.eligible[d];
    if (!el.length) continue;
    const load = M.divisions[d].kind === 'K' ? loadK : loadP;
    let b = el[0];
    for (const c of el) if (load[c] < load[b]) b = c;
    load[b] += M.divisions[d].work;
    orders[b].push(d);
  }
  return orders;
}

/** Adds the divisions a plan lacks, each to the end of the eligible court with the least work. */
export function complete(M: Model, orders: number[][]): number[][] {
  const o = M.courts.map((_, c) => [...(orders[c] ?? [])]);
  const placed = new Set(o.flat());
  const load = o.map(l => l.reduce((a, d) => a + M.divisions[d].work, 0));
  M.divisions.forEach((dv, d) => {
    if (placed.has(d) || !M.eligible[d].length) return;
    let b = M.eligible[d][0];
    for (const c of M.eligible[d]) if (load[c] < load[b]) b = c;
    o[b].push(d); load[b] += dv.work;
  });
  return o;
}

/** The published timetable as a plan: each court's categories in published order, with any new ones added. */
export function publishedPlan(M: Model): number[][] | null {
  if (!M.pubStart.some(x => x >= 0)) return null;
  const o: number[][] = M.courts.map(() => []);
  const ds = M.divisions.map((_, d) => d).filter(d => M.pubStart[d] >= 0 && M.eligible[d].includes(M.pubCourt[d]));
  ds.sort((a, b) => M.pubStart[a] - M.pubStart[b] || a - b);
  for (const d of ds) o[M.pubCourt[d]].push(d);
  return complete(M, o);
}

/** A quick plan (the benchmark's A0): the best of three simple rules. Instant; a starting point. */
export function quickPlan(M: Model): number[][] {
  const ids = M.divisions.map((_, i) => i);
  const rules = [
    [...ids].sort((a, b) => M.divisions[b].work - M.divisions[a].work || a - b),
    [...ids].sort((a, b) => M.divisions[b].alone - M.divisions[a].alone || a - b),
    [...ids].sort((a, b) => M.divisions[a].rank - M.divisions[b].rank),
  ];
  let best: number[][] = [], bestF = Infinity;
  const pub = publishedPlan(M);
  for (const o of [...(pub ? [pub] : []), ...rules.map(r => spread(M, r))]) {
    const f = score(M, decode(M, o));
    if (f < bestF) { bestF = f; best = o; }
  }
  return best;
}

/**
 * Searches for a shorter day (the benchmark's A2): simulated annealing over plans, moving a category
 * to another court, swapping two, or reordering one court, with restarts from the best. Stops when
 * `budgetMs` is used up (as `now` counts it). Returns the best plan found and how it went.
 */
export function anneal(M: Model, init: number[][], budgetMs: number, rand: () => number, now: () => number = () => performance.now()) {
  const t0 = now();
  const C = M.courts.length;
  const int = (n: number) => Math.floor(rand() * n);
  const pick = <T>(xs: T[]) => xs[int(xs.length)];
  const evaluate = (o: number[][]) => { const sch = decode(M, o); return { o, sch, f: score(M, sch), bal: balance(M, sch) }; };
  let cur = evaluate(init), best = cur;
  let evals = 1, sinceBest = 0;
  const T0 = 120, T1 = 2;
  while (C > 0 && M.divisions.length > 1) {
    const el = now() - t0;
    if (el > budgetMs) break;
    const temp = T0 * Math.pow(T1 / T0, el / budgetMs);
    // The walk counts uneven courts more while the temperature is high (60 times at first, as much as the
    // score at the end): once the kyorugi courts are fitted around a poomsae court left idle, no single
    // change undoes it without a later day. The best plan is always judged by the score alone.
    const extra = BALANCE_WEIGHT * (temp / T1 - 1);
    const o = cur.o.map(x => [...x]);
    const x = rand();
    if (x < 0.4) {                                         // move a category to another court
      const late = cur.sch.courtEnd.indexOf(Math.max(...cur.sch.courtEnd));
      const from = rand() < 0.5 && o[late].length ? late : int(C);
      if (!o[from].length) continue;
      const d = pick(o[from]);
      const to = M.eligible[d].filter(c => c !== from);
      if (!to.length) continue;
      // Half the time to the court that finishes first: what evens out courts the day's end leaves free.
      const c = rand() < 0.5 ? pick(to) : to.reduce((a, b) => (cur.sch.courtEnd[b] < cur.sch.courtEnd[a] ? b : a));
      o[from].splice(o[from].indexOf(d), 1);
      o[c].splice(int(o[c].length + 1), 0, d);
    } else if (x < 0.7) {                                  // swap two categories between courts
      const c1 = int(C), c2 = int(C);
      if (c1 === c2 || !o[c1].length || !o[c2].length) continue;
      const i = int(o[c1].length), j = int(o[c2].length);
      const d = o[c1][i], e = o[c2][j];
      if (!M.eligible[d].includes(c2) || !M.eligible[e].includes(c1)) continue;
      o[c1][i] = e; o[c2][j] = d;
    } else {                                               // reorder one court
      const c = int(C);
      if (o[c].length < 2) continue;
      const [d] = o[c].splice(int(o[c].length), 1);
      o[c].splice(int(o[c].length + 1), 0, d);
    }
    const cand = evaluate(o);
    evals++;
    const delta = cand.f - cur.f + extra * (cand.bal - cur.bal);
    if (delta <= 0 || rand() < Math.exp(-delta / temp)) cur = cand;
    if (cur.f < best.f - 1e-9) { best = cur; sinceBest = 0; }
    else if (++sinceBest > 1500) { cur = best; sinceBest = 0; }
  }
  return { orders: best.o, schedule: best.sch, score: best.f, evals, ms: now() - t0 };
}

/** The times to publish for a schedule: each category that runs, with its court, start and end. */
export function publishTimes(M: Model, sch: Schedule): Record<string, PublishedTime> {
  const out: Record<string, PublishedTime> = {};
  M.divisions.forEach((dv, d) => {
    if (sch.divStart[d] < 0) return;
    const f = finalOf(M, d);
    out[dv.catId] = { court: sch.courtOf[d], start: sch.divStart[d], end: sch.divEnd[d], ...(f >= 0 && sch.start[f] >= 0 ? { final: { court: sch.court[f], start: sch.start[f] } } : {}) };
  });
  return out;
}

/** Whether times worked out now differ from published ones (a category, court, start, end or final). */
export function publicationDiffers(now: Record<string, PublishedTime>, pub: Record<string, PublishedTime>): boolean {
  const ks = Object.keys(now);
  if (ks.length !== Object.keys(pub).length) return true;
  return ks.some(id => {
    const a = now[id], b = pub[id];
    return !b || a.court !== b.court || a.start !== b.start || a.end !== b.end
      || (a.final?.court ?? -1) !== (b.final?.court ?? -1) || (a.final?.start ?? -1) !== (b.final?.start ?? -1);
  });
}

/** Plan by category ids (what the record keeps) to plan by division index, for one model. */
export function toOrders(M: Model, courts: string[][]): number[][] {
  return M.courts.map((_, c) => (courts[c] ?? []).map(id => M.index.get(id) ?? -1).filter(d => d >= 0));
}
export const toIds = (M: Model, orders: number[][]) => orders.map(list => list.map(d => M.divisions[d].catId));

/** HH:MM for seconds from midnight. */
export const clock = (sec: number) => `${String(Math.floor(sec / 3600)).padStart(2, '0')}:${String(Math.floor(sec / 60) % 60).padStart(2, '0')}`;
