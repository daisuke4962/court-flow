// How entries and bouts are named on every page (the organiser's, staff devices, printed sheets).
import { entryName, type Athlete, type BoutLabel, type Entry, type Method } from '@court-flow/shared';
import type { Key, T } from './i18n.ts';

/** The words for each way a bout is won. */
export const METHOD_KEY: Record<Method, Key> = {
  pts: 'methPts', gdp: 'methGdp', sup: 'methSup', rsc: 'methRsc', pun: 'methPun', wdr: 'methWdr', dsq: 'methDsq', wo: 'methWo',
};

/** Short marks for each way a bout is won, as written on a bracket (points show the score instead). */
export const METHOD_SHORT: Record<Method, string> = {
  pts: 'PTF', gdp: 'GDP', sup: 'SUP', rsc: 'RSC', pun: 'PUN', wdr: 'WDR', dsq: 'DSQ', wo: 'W.O.',
};

/** The club (or clubs, for a pair or team) of an entry. */
export const clubText = (e: Entry, athletes: Map<string, Athlete>) =>
  [...new Set(e.athleteIds.map(id => athletes.get(id)?.club ?? '').filter(Boolean))].join('・');

/** An entry's name, or '' when names are not shown (the link from outside the venue). */
export function shownName(e: Entry | undefined, athletes: Map<string, Athlete>): string {
  if (!e) return '?';
  const n = entryName(e, athletes);
  return n.replace(/[・\s?]/g, '') ? n : '';
}

/** "決勝", "準決勝", "2回戦", "3位決定戦", "総当たり 2巡目", "演武（12名）". */
export function roundText(l: BoutLabel, t: T): string {
  if (l.kind === 'third') return t('rThird');
  if (l.kind === 'rr') return t('rRR', { n: l.round });
  if (l.kind === 'score') return t('rScore', { n: l.n });
  const back = l.rounds - l.round;
  return back === 0 ? t('rFinal') : back === 1 ? t('rSemi') : back === 2 ? t('rQuarter') : t('rRound', { n: l.round });
}
