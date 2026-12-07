// Seconds (the coach who sits at the court with a competitor). Where the tournament registers them, a
// club has so many, and the timetable tries not to have more of its bouts going on other courts at once
// than it has seconds. Open tournaments have no such rule, so this is off unless the settings turn it on.
//
// Who fights in a later round is not known, so each bout carries how likely each club is to be in it:
// round one (after the draw), round robins and the poomsae performance order are sure; later rounds go
// by the chance of getting there, each bout an even match. The timetable's score adds the time a club is
// expected to be short of seconds, weighed again by how likely that is, so a sure clash counts fully and
// one that needs two upsets hardly at all. Like the rest time it is a wish, not a rule: the day is not
// made much longer for it.
import type { State } from './state.ts';
import type { Model, Schedule } from './schedule.ts';

/** Time for a second to get from one court to another, added after each bout. */
export const SECOND_GAP = 120;
/** A second of expected clash costs this much against a second of the day. */
export const SECOND_WEIGHT = 0.3;
export const MAX_SECONDS = 10;
const MAX_CLUBS = 3000;

/** Where a club may be in a task: its index, the chance, and the part of the task [a, b) (fractions). */
export interface SecondAt { club: number; w: number; a: number; b: number }

export interface SecondsModel {
  clubs: string[];
  /** Seconds each club has. */
  cap: number[];
  /** For each task, the clubs that may be in it. */
  at: SecondAt[][];
  /** For each club, where it may be: the same as `at`, by club (task, chance, part). */
  byClub: { task: number; w: number; a: number; b: number }[][];
}

/** Why the seconds part of the settings cannot be saved, or null. */
export function checkSecondsOf(of: unknown): string | null {
  if (!of || typeof of !== 'object' || Array.isArray(of)) return 'format';
  const ks = Object.keys(of);
  if (ks.length > MAX_CLUBS || ks.some(k => k.length > 200)) return 'format';
  if (Object.values(of).some(n => !Number.isInteger(n) || n < 1 || n > MAX_SECONDS)) return 'range';
  return null;
}

/** The clubs with competitors in the tournament, in Japanese collation order ('' for no club is left out). */
export function secondClubs(s: State): string[] {
  const inUse = new Set(s.entries.filter(e => !e.withdrawn).flatMap(e => e.athleteIds));
  const out = new Set<string>();
  for (const a of s.athletes) if (inUse.has(a.id) && a.club) out.add(a.club);
  return [...out].sort((a, b) => a.localeCompare(b, 'ja'));
}

/** How many seconds a club has (1 unless set). */
export const secondsOfClub = (s: State, club: string) => s.settings.secondsOf?.[club] ?? 1;

/** The seconds part of the model, or null when the settings do not ask for it. */
export function secondsModel(s: State, M: Pick<Model, 'tasks' | 'divisions'>, members: Map<string, string[]>): SecondsModel | null {
  if (!s.settings.seconds) return null;
  const clubOf = new Map(s.athletes.map(a => [a.id, a.club]));
  const clubs: string[] = [];
  const index = new Map<string, number>();
  const entryClubs = new Map<string, number[]>();
  for (const e of s.entries) {
    const cs = [...new Set(e.athleteIds.map(a => clubOf.get(a) ?? '').filter(Boolean))];
    entryClubs.set(e.id, cs.map(c => {
      let i = index.get(c);
      if (i === undefined) { i = clubs.length; clubs.push(c); index.set(c, i); }
      return i;
    }));
  }
  // The chance each club is in a group of entries, from the chance of each entry.
  const clubShares = (dist: Map<string, number>) => {
    const out = new Map<number, number>();
    for (const [e, p] of dist) for (const c of entryClubs.get(e) ?? []) out.set(c, (out.get(c) ?? 0) + p);
    return out;
  };
  const at: SecondAt[][] = M.tasks.map(() => []);
  const win: Map<string, number>[] = M.tasks.map(() => new Map());
  for (const t of M.tasks) {
    const catId = M.divisions[t.div].catId;
    const ids = members.get(catId) ?? [];
    const l = t.label;
    if (l.kind === 'score') {
      // Each competitor's turn in the performance order; before the draw, anywhere in the group.
      const draw = s.draws[catId];
      const order = draw ? draw.slots.filter((x): x is string => !!x && ids.includes(x)) : [];
      if (order.length === ids.length && ids.length) {
        order.forEach((e, i) => { for (const c of entryClubs.get(e) ?? []) at[t.id].push({ club: c, w: 1, a: i / order.length, b: (i + 1) / order.length }); });
      } else {
        for (const [c, p] of clubShares(new Map(ids.map(e => [e, 1 / ids.length])))) at[t.id].push({ club: c, w: Math.min(1, p), a: 0, b: 1 });
      }
      continue;
    }
    if (l.kind === 'rr') {
      for (const c of new Set(t.entries.flatMap(e => entryClubs.get(e) ?? []))) at[t.id].push({ club: c, w: 1, a: 0, b: 1 });
      continue;
    }
    // A bracket bout: who may come in from each side, and the chance.
    const sides = t.feeds.map(f => {
      if (f.k === 'entry') return new Map([[f.id, 1]]);
      if (f.k === 'win' || f.k === 'lose') return win[f.task];
      return new Map(ids.map(e => [e, 1 / Math.max(1, ids.length)]));
    });
    const w = win[t.id];
    for (const side of sides) for (const [e, p] of side) w.set(e, (w.get(e) ?? 0) + p / sides.length);
    const none = new Map<number, number>();
    for (const side of sides) for (const [c, p] of clubShares(side)) none.set(c, (none.get(c) ?? 1) * (1 - Math.min(1, p)));
    for (const [c, q] of none) if (1 - q > 1e-6) at[t.id].push({ club: c, w: 1 - q, a: 0, b: 1 });
  }
  const byClub = clubs.map(() => [] as SecondsModel['byClub'][number]);
  at.forEach((xs, task) => { for (const x of xs) byClub[x.club].push({ task, w: x.w, a: x.a, b: x.b }); });
  return { clubs, cap: clubs.map(c => secondsOfClub(s, c)), at, byClub };
}

/** A club short of seconds: from when to when, on which courts, and how likely. */
export interface SecondClash { club: string; from: number; to: number; courts: number[]; p: number }

/**
 * Sweeps the day club by club. In each stretch of time each court has the club with some chance (one
 * per court: a second stays at their court between its bouts). `cost` adds up the time beyond the club's
 * seconds that is expected, times the chance of being short at all; `clashes` (with `list`) are the
 * stretches where it may be short.
 */
export function secondsClash(M: Model, sch: Schedule, list = false): { cost: number; clashes: SecondClash[] } {
  const S = M.seconds;
  const clashes: SecondClash[] = [];
  if (!S) return { cost: 0, clashes };
  const C = M.courts.length;
  let cost = 0;
  // Scratch, reused for every club.
  const act: number[][] = Array.from({ length: C }, () => []);
  const ps: number[] = [];
  let dist = new Float64Array(C + 2), nd = new Float64Array(C + 2);
  for (let club = 0; club < S.clubs.length; club++) {
    const xs = S.byClub[club];
    if (xs.length < 2) continue;
    const k = S.cap[club];
    const st: number[] = [], en: number[] = [], ct: number[] = [], w: number[] = [];
    const courts = new Set<number>();
    for (const x of xs) {
      const t0 = sch.start[x.task];
      if (t0 < 0) continue;
      const len = sch.end[x.task] - t0;
      st.push(t0 + len * x.a); en.push(t0 + len * x.b + SECOND_GAP); ct.push(sch.court[x.task]); w.push(x.w);
      courts.add(sch.court[x.task]);
    }
    if (courts.size <= k) continue;
    const n = st.length;
    const byS = Array.from({ length: n }, (_, i) => i).sort((a, b) => st[a] - st[b]);
    const byE = Array.from({ length: n }, (_, i) => i).sort((a, b) => en[a] - en[b]);
    for (const l of act) l.length = 0;
    let busy = 0, i = 0, j = 0, t = -Infinity;
    let last: SecondClash | null = null;
    while (j < n) {
      // The next time something starts or ends; ends first, so touching bouts do not overlap.
      const next = i < n && st[byS[i]] < en[byE[j]] ? st[byS[i]] : en[byE[j]];
      if (busy > k && next > t) {
        ps.length = 0;
        for (let c = 0; c < C; c++) if (act[c].length) { let m = 0; for (const v of act[c]) if (w[v] > m) m = w[v]; ps.push(m); }
        dist.fill(0); dist[0] = 1;
        for (let q = 0; q < ps.length; q++) {
          nd.fill(0);
          for (let x = 0; x <= q; x++) { nd[x] += dist[x] * (1 - ps[q]); nd[x + 1] += dist[x] * ps[q]; }
          [dist, nd] = [nd, dist];
        }
        let over = 0, short = 0;
        for (let x = k + 1; x <= ps.length; x++) { over += (x - k) * dist[x]; short += dist[x]; }
        cost += over * short * (next - t);
        if (list && short >= 1e-3) {
          const cs: number[] = [];
          for (let c = 0; c < C; c++) if (act[c].length) cs.push(c);
          if (last && last.to === t && last.courts.join() === cs.join()) { last.to = next; last.p = Math.max(last.p, short); }
          else { last = { club: S.clubs[club], from: t, to: next, courts: cs, p: short }; clashes.push(last); }
        }
      }
      t = next;
      while (j < n && en[byE[j]] <= t) {
        const v = byE[j++], l = act[ct[v]];
        l.splice(l.indexOf(v), 1);
        if (!l.length) busy--;
      }
      while (i < n && st[byS[i]] <= t) {
        const v = byS[i++];
        if (en[v] <= t) continue;
        if (!act[ct[v]].length) busy++;
        act[ct[v]].push(v);
      }
    }
  }
  clashes.sort((a, b) => b.p - a.p || a.from - b.from);
  return { cost, clashes };
}
