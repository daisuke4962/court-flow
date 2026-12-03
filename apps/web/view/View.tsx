// The view-only pages, for anyone: /view/ is the page for phones (find your bouts, each court's bouts,
// brackets and results); /view/?screen=all is the venue monitor for every court, and
// /view/?screen=court&court=2 the one at a court's entrance. Nothing here changes the tournament.
import { useMemo } from 'react';
import {
  courtQueues, dayTimetable, forecast, toOrders,
  type Athlete, type Day, type DayTimetable, type Entry, type Forecast, type PublicReply, type State, type WaitItem,
} from '@court-flow/shared';
import { usePublicTournament } from '../src/api.ts';
import { dayUnderWay, runningDay, useClock } from '../src/clock.ts';
import { useLang } from '../src/i18n.ts';
import { MonitorAll, MonitorCourt } from './Monitor.tsx';
import { Phone } from './Phone.tsx';

const params = new URLSearchParams(location.search);

export interface DayData {
  s: State;
  names: boolean;
  practice: boolean;
  day: Day;
  live: boolean;
  now: number;
  tt: DayTimetable | null;
  /** Every court's bouts still to come, all of them (WaitItem.ahead = bouts before it on its court). */
  queues: WaitItem[][] | null;
  es: Map<string, Entry>;
  athletes: Map<string, Athlete>;
}

/** The day being run, its timetable from the time now, and what is still to come on each court. */
export function useDay(reply: PublicReply, now: number): DayData {
  const s = reply.state;
  const day = runningDay(s);
  const live = dayUnderWay(s, day);
  const tt = useMemo(() => dayTimetable(s, day.id, live ? now : undefined), [s, day.id, live, now]);
  const queues = useMemo(() => (tt ? courtQueues(s, tt, 100000) : null), [s, tt]);
  const es = useMemo(() => new Map(s.entries.map(e => [e.id, e])), [s.entries]);
  const athletes = useMemo(() => new Map(s.athletes.map(a => [a.id, a])), [s.athletes]);
  return { s, names: reply.names, practice: !!reply.practice, day, live, now, tt, queues, es, athletes };
}

const seeded = () => { let x = 12345; return () => (x = (x * 16807) % 2147483647) / 2147483647; };
/** Time ranges (10% to 90%) for the day under way. */
export function useForecast(d: DayData): Forecast | null {
  const plan = d.s.plans[d.day.id];
  return useMemo(() => (d.tt && d.live && plan ? forecast(d.tt.M, toOrders(d.tt.M, plan.courts), 100, seeded()) : null), [d.tt, d.live, plan]);
}

export function View() {
  const { t, lang, setLang } = useLang();
  const { reply, conn } = usePublicTournament();
  const screen = params.get('screen');
  const now = useClock(screen ? 10000 : 30000);
  if (!reply) return <div className="viewload">{conn === 'offline' ? t('offline') : t('viewLoading')}</div>;
  const court = Math.max(0, Number(params.get('court') || 1) - 1);
  return screen === 'all' ? <MonitorAll t={t} reply={reply} now={now} offline={conn === 'offline'} />
    : screen === 'court' ? <MonitorCourt t={t} reply={reply} now={now} court={court} offline={conn === 'offline'} />
    : <Phone t={t} reply={reply} now={now} offline={conn === 'offline'} lang={lang} setLang={setLang} />;
}
