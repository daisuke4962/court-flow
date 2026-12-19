// What the view-only pages (venue monitors, phones, the link from outside the venue) are sent: the
// tournament without what they have no need for (birth dates, weights, ranks, notes, seeds, the
// category named on the entry form, reception and its weights, calls to HQ, notices for staff only), and without names when `names` is off (the outside link, unless
// the organiser shows them there).
import { blankAthlete } from './entries.ts';
import type { State } from './state.ts';

export function publicState(s: State, names: boolean): State {
  return {
    ...s,
    athletes: s.athletes.map(a => ({ ...blankAthlete(a.id), name: names ? a.name : '', kana: names ? a.kana : '', club: a.club, ...(a.nat ? { nat: a.nat } : {}) })),
    entries: s.entries.map(e => ({ ...e, label: names ? e.label : '', categoryHint: '' })),
    seeds: {},
    checkins: {},
    calls: [],
    notices: s.notices.filter(n => n.screens),
    checklist: null,
    incidents: [],
    roster: [],
    random: {},
    randomKg: {},
  };
}

/** What staff devices are sent: everything but the accident records, which stay at HQ. */
export const staffState = (s: State): State => ({ ...s, incidents: [] });
