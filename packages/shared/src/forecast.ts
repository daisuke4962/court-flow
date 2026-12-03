// How sure the times are: the day run many times with bouts taking longer or shorter at random, and for
// each bout, each court and the day the time by which 1 run in 10 is done (lo) and 9 in 10 (hi).
//
// Every bout varies on its own (one goes the distance, another ends early), and the whole day a little
// together (a slow start, a long medical stop). The middle stays where the plan puts it: the spread is
// around the expected times, not a second guess of them. Bouts already fought do not vary.
import { decode, type Model } from './schedule.ts';

export interface Range { lo: number; hi: number }

export interface Forecast {
  runs: number;
  /** Each task's start (-1 both when it does not run or has been fought). */
  start: Range[];
  /** Each court's last bout ends. */
  courtEnd: Range[];
  /** The day ends. */
  end: Range;
}

/** Spread of one bout's length, and of the whole day's pace (log scale: 0.3 is about ±30%). */
export const SPREAD = { bout: 0.3, day: 0.08 };

const quantile = (v: number[], q: number) => {
  if (!v.length) return -1;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
};

/** Runs the plan `runs` times with random bout lengths. `rand` gives numbers in [0, 1). */
export function forecast(M: Model, orders: number[][], runs: number, rand: () => number): Forecast {
  const gauss = () => {
    let u = 0;
    while (u === 0) u = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
  };
  const T = M.tasks.length, C = M.courts.length;
  const starts: number[][] = M.tasks.map(() => []);
  const courtEnds: number[][] = M.courts.map(() => []);
  const ends: number[] = [];
  for (let r = 0; r < runs; r++) {
    const day = Math.exp(SPREAD.day * gauss() - SPREAD.day ** 2 / 2);
    const tasks = M.tasks.map(t => (M.done[t.id] >= 0 ? t
      : { ...t, dur: Math.max(30, Math.round(t.dur * day * Math.exp(SPREAD.bout * gauss() - SPREAD.bout ** 2 / 2))) }));
    const sch = decode({ ...M, tasks }, orders);
    for (let i = 0; i < T; i++) if (sch.start[i] >= 0 && M.done[i] < 0) starts[i].push(sch.start[i]);
    for (let c = 0; c < C; c++) if (sch.court.includes(c)) courtEnds[c].push(sch.courtEnd[c]);
    ends.push(sch.end_);
  }
  const range = (v: number[]): Range => ({ lo: quantile(v, 0.1), hi: quantile(v, 0.9) });
  return { runs, start: starts.map(range), courtEnd: courtEnds.map(range), end: range(ends) };
}
