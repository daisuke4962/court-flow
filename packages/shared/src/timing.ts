// Times carried to the next tournament: how long bouts and performances really took at an earlier one
// (from the gaps between its results, against its plan), as settings the next one can take. A kyorugi
// bout carries as the share of stoppages (so a change of rounds or round length still counts), a
// poomsae performer as their time.
import { boutSeconds, type BoutTime } from './settings.ts';
import { measuredPace, PACE_MIN_SAMPLES } from './schedule.ts';
import type { State } from './state.ts';

export interface CarriedTimes {
  /**
   * null when the tournament has too few results in that event to tell. `capped`: the bouts took less
   * than their rounds and breaks alone (low), or stoppages more than doubled them (high).
   */
  K: { n: number; ratio: number; plannedSec: number; measuredSec: number; slackPct: number; plannedSlack: number; capped: 'low' | 'high' | null } | null;
  P: { n: number; ratio: number; plannedSec: number; measuredSec: number } | null;
}

/** The stoppage share (0 to 100, in fives, as the settings offer) that makes a bout take about `sec`. */
export function slackFor(b: BoutTime, sec: number): number {
  const fighting = b.rounds * b.roundSec;
  const x = ((sec - Math.max(0, b.rounds - 1) * b.breakSec - b.changeSec) / fighting - 1) * 100;
  return Math.min(100, Math.max(0, Math.round(x / 5) * 5));
}

export function carriedTimes(s: State): CarriedTimes {
  const pace = measuredPace(s);
  const set = s.settings;
  const K = pace.nK >= PACE_MIN_SAMPLES ? (() => {
    const plannedSec = boutSeconds(set.bout);
    const measuredSec = Math.round(plannedSec * pace.K);
    const slackPct = slackFor(set.bout, measuredSec);
    const capped = slackPct === 0 && boutSeconds({ ...set.bout, slackPct: 0 }) > measuredSec + 30 ? 'low' as const
      : slackPct === 100 && boutSeconds({ ...set.bout, slackPct: 100 }) < measuredSec - 30 ? 'high' as const : null;
    return { n: pace.nK, ratio: pace.K, plannedSec, measuredSec, slackPct, plannedSlack: set.bout.slackPct, capped };
  })() : null;
  const P = pace.nP >= PACE_MIN_SAMPLES
    ? { n: pace.nP, ratio: pace.P, plannedSec: set.poomsaeSec, measuredSec: Math.round(set.poomsaeSec * pace.P) }
    : null;
  return { K, P };
}

/** A poomsae time as the settings offer it: in 15 seconds, from 1 to 10 minutes. */
export const poomsaeSetting = (sec: number) => Math.min(600, Math.max(60, Math.round(sec / 15) * 15));
