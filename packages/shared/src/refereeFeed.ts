// What Referee Flow (the referee assignment app) reads from Court Flow over the venue's network: each
// court's bouts still to come, in order, with who is in them — or, for a side not known yet, everyone who
// may still come through it — and their nationality, club and region, so referees can be kept apart from
// them. A poomsae group comes as one item with its performers in order.
//
// The first item on each court is the bout on now (or next up): Court Flow knows when a bout ends (its
// result), not when it starts.
import { dayTimetable } from './bouts.ts';
import { boutKey, type BoutLabel, type Feed } from './schedule.ts';
import { performers } from './waiting.ts';
import type { Day } from './settings.ts';
import type { State } from './state.ts';

export interface RefCompetitor {
  name: string;
  /** For a pair or team, every member's (different ones only). Empty when not known. */
  nats: string[];
  clubs: string[];
  regions: string[];
}

export interface RefSide {
  /** The entry, once known. */
  entry: string | null;
  /** Everyone who may still come into this side (just `entry` once it is known). */
  possible: string[];
}

export interface RefFeedItem {
  /** Stable within the day: "<category id>|<bout name>". */
  id: string;
  court: number;
  no: number;
  /** "2-15". */
  label: string;
  event: 'K' | 'P';
  catId: string;
  catName: string;
  /** F, SF, QF, R16…, 3rd, RR1…, or P (a poomsae group). */
  round: string;
  start: number;
  end: number;
  /** Kyorugi and poomsae brackets: upper (blue) and lower (red). Empty for a poomsae group. */
  sides: RefSide[];
  /** A poomsae group: the performers still to perform, in order. */
  performers?: string[];
}

export interface RefFeed {
  day: { id: string; date: string; n: number } | null;
  courts: number;
  items: RefFeedItem[];
  /** The day's bouts (and poomsae groups) that have ended, by id: so Referee Flow need not guess. */
  ended: string[];
  competitors: Record<string, RefCompetitor>;
}

/** The day being run: the one dated today, else the last with results, else the first. */
export function feedDay(s: State, today: string): Day | null {
  const byDate = s.days.find(d => d.date && d.date === today);
  if (byDate) return byDate;
  const first = s.days[0]?.id;
  const withResults = s.days.filter(d => s.categories.some(c => (c.dayId || first) === d.id && (s.results[c.id] || s.scores[c.id])));
  return withResults[withResults.length - 1] ?? s.days[0] ?? null;
}

export function roundName(l: BoutLabel): string {
  if (l.kind === 'third') return '3rd';
  if (l.kind === 'rr') return `RR${l.round}`;
  if (l.kind === 'score') return 'P';
  const left = l.rounds - l.round;
  return left === 0 ? 'F' : left === 1 ? 'SF' : left === 2 ? 'QF' : `R${2 ** (left + 1)}`;
}

/** Each court's next `perCourt` items on the day being run, as of `now` (seconds from midnight). */
export function refereeFeed(s: State, today: string, now: number, perCourt: number): RefFeed {
  const day = feedDay(s, today);
  const empty: RefFeed = { day: null, courts: 0, items: [], ended: [], competitors: {} };
  if (!day) return empty;
  const tt = dayTimetable(s, day.id, now);
  const dayInfo = { id: day.id, date: day.date, n: s.days.findIndex(d => d.id === day.id) + 1 };
  if (!tt) return { ...empty, day: dayInfo };
  const { M } = tt;
  const cats = new Map(s.categories.map(c => [c.id, c]));
  const live = new Set(s.entries.filter(e => !e.withdrawn).map(e => e.id));
  const inCat = (catId: string) => s.entries.filter(e => live.has(e.id) && s.assigned[e.id] === catId).map(e => e.id);

  // Who may come out of a bout's two sides, as far as results tell.
  const memo = new Map<number, RefSide[]>();
  const sidesOf = (task: number): RefSide[] => {
    const hit = memo.get(task);
    if (hit) return hit;
    const t = M.tasks[task];
    const catId = M.divisions[t.div].catId;
    const res = s.results[catId] ?? {};
    const side = (f: Feed): RefSide => {
      if (f.k === 'entry') return { entry: f.id, possible: [f.id] };
      if (f.k === 'tbd') return { entry: null, possible: inCat(catId) };
      const r = res[boutKey(M.tasks[f.task])];
      const before = sidesOf(f.task);
      const all = [...new Set(before.flatMap(x => x.possible))];
      if (!r) return { entry: null, possible: all };
      const who = f.k === 'win' ? r.winner : before.map(x => x.entry).find(x => x !== null && x !== r.winner) ?? null;
      return who ? { entry: who, possible: [who] } : { entry: null, possible: all.filter(x => x !== r.winner) };
    };
    const out = t.feeds.map(side);
    memo.set(task, out);
    return out;
  };

  const byCourt = M.courts.map(() => [] as typeof tt.bouts);
  const ended: string[] = [];
  for (const b of tt.bouts) {
    if (M.done[b.task] < 0) byCourt[b.court].push(b);
    else ended.push(`${b.catId}|${boutKey(M.tasks[b.task])}`);
  }
  const items: RefFeedItem[] = [];
  byCourt.forEach(list => {
    list.sort((a, b) => a.start - b.start || a.no - b.no);
    for (const b of list.slice(0, perCourt)) {
      const t = M.tasks[b.task];
      const key = boutKey(t);
      const item: RefFeedItem = {
        id: `${b.catId}|${key}`, court: b.court, no: b.no, label: `${b.court + 1}-${b.no}`,
        event: t.kind, catId: b.catId, catName: cats.get(b.catId)?.name ?? '', round: roundName(t.label),
        start: b.start, end: b.end, sides: [],
      };
      if (t.label.kind === 'score') {
        const sc = s.scores[b.catId] ?? {};
        item.performers = performers(s, b.catId).filter(id => !sc[id]);
      } else {
        // Live entries only: a withdrawn one never comes.
        item.sides = sidesOf(b.task).map(x => ({ entry: x.entry, possible: x.possible.filter(id => live.has(id)) }));
      }
      items.push(item);
    }
  });

  const athletes = new Map(s.athletes.map(a => [a.id, a]));
  const wanted = new Set(items.flatMap(it => [...it.sides.flatMap(x => x.possible), ...(it.performers ?? [])]));
  const competitors: Record<string, RefCompetitor> = {};
  const uniq = (xs: (string | undefined)[]) => [...new Set(xs.map(x => (x ?? '').trim()).filter(Boolean))];
  for (const e of s.entries) {
    if (!wanted.has(e.id)) continue;
    const members = e.athleteIds.map(id => athletes.get(id)).filter(a => !!a);
    competitors[e.id] = {
      name: e.type === 'single' ? members[0]?.name ?? '' : e.label || members.map(a => a.name).join('・'),
      nats: uniq(members.map(a => a.nat)),
      clubs: uniq(members.map(a => a.club)),
      regions: uniq(members.map(a => a.region)),
    };
  }
  return { day: dayInfo, courts: M.courts.length, items, ended, competitors };
}
