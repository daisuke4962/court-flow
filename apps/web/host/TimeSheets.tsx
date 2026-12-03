// Printed timetables: by court, each court's bouts in order, and by club. All come from the day's plan
// as it is now, with bout numbers; the header says whether that is the published version.
import {
  boutNo, clock, entryName, firstBout, publicationDiffers, publishTimes,
  type Bout, type BoutLabel, type Day, type DayTimetable, type Entry, type Feed, type State,
} from '@court-flow/shared';
import type { T } from '../src/i18n.ts';
import { clubText, type SheetContext } from './Sheets.tsx';

/** "決勝", "準決勝", "2回戦", "3位決定戦", "総当たり 2巡目", "演武（12名）". */
export function roundText(l: BoutLabel, t: T): string {
  if (l.kind === 'third') return t('rThird');
  if (l.kind === 'rr') return t('rRR', { n: l.round });
  if (l.kind === 'score') return t('rScore', { n: l.n });
  const back = l.rounds - l.round;
  return back === 0 ? t('rFinal') : back === 1 ? t('rSemi') : back === 2 ? t('rQuarter') : t('rRound', { n: l.round });
}

/** One side of a bout: the entry, or whose winner or loser it will be. */
function side(f: Feed | undefined, tt: DayTimetable, x: SheetContext, es: Map<string, Entry>) {
  if (!f || f.k === 'tbd') return <span className="muted">{x.t('sideTbd')}</span>;
  if (f.k === 'entry') {
    const e = es.get(f.id);
    if (!e) return <span className="muted">{x.t('sideTbd')}</span>;
    return <><b>{entryName(e, x.athletes)}</b> <span className="small">{clubText(e, x.athletes)}</span></>;
  }
  const b = tt.byTask[f.task];
  const no = b ? boutNo(b) : '?';
  return <span>{x.t(f.k === 'win' ? 'sideWinner' : 'sideLoser', { no })}</span>;
}

/** The status of what is printed against the published timetable. */
function pubStatus(s: State, day: Day, tt: DayTimetable, t: T): { text: string; draft: boolean } {
  const pub = s.published[day.id];
  if (!pub || pub.off) return { text: t('notPublished'), draft: true };
  if (publicationDiffers(publishTimes(tt.M, tt.sch), pub.times)) return { text: t('changedSincePub', { v: pub.version }), draft: true };
  return { text: t('pubVersion', { v: pub.version, at: pub.at }), draft: false };
}

function DayHead({ x, day, n, title, tt }: { x: SheetContext; day: Day; n: number; title: string; tt: DayTimetable }) {
  const { t, s } = x;
  const st = pubStatus(s, day, tt, t);
  return (
    <header className="sheethead">
      <div className="tourn"><span>{s.settings.name || t('untitled')}</span><span>{s.days.length > 1 ? `${t('day', { n })} ` : ''}{day.date}</span></div>
      <h1>{title}</h1>
      <div className="meta">{st.draft ? <span className="draft">{st.text}</span> : st.text}</div>
    </header>
  );
}

const name = (s: State, id: string) => s.categories.find(c => c.id === id)?.name ?? '?';
const span = (bs: Bout[]) => (bs.length ? (bs.length === 1 ? boutNo(bs[0]) : `${boutNo(bs[0])}〜${boutNo(bs[bs.length - 1])}`) : '');

/** Each court's categories with their times and bout numbers. */
export function CourtTimesSheet({ x, day, n, tt }: { x: SheetContext; day: Day; n: number; tt: DayTimetable }) {
  const { t, s } = x;
  const { M, sch, bouts } = tt;
  return (
    <section className="sheet flow">
      <DayHead x={x} day={day} n={n} title={t('sheetCourtTimes')} tt={tt} />
      {M.courts.map((_, c) => {
        const divs = M.divisions.map((_, d) => d).filter(d => sch.courtOf[d] === c && sch.divStart[d] >= 0)
          .sort((a, b) => sch.divStart[a] - sch.divStart[b]);
        const finals = bouts.filter(b => b.court === c && M.detach[b.task]);
        return (
          <div key={c} className="courtblock">
            <h2 className="finalhead">{t('schCourt', { n: c + 1 })}</h2>
            <table className="ptable">
              <thead><tr><th>{t('colTime')}</th><th>{t('colCategory')}</th><th className="n">{t('colEntriesShort')}</th><th>{t('colBoutNos')}</th><th>{t('colFinal')}</th></tr></thead>
              <tbody>
                {divs.map(d => {
                  const own = bouts.filter(b => b.div === d && !M.detach[b.task]);
                  const fin = bouts.find(b => b.div === d && M.tasks[b.task].final && b.label.kind === 'bout');
                  const ownEnd = own.length ? Math.max(...own.map(b => b.end)) : sch.divEnd[d];
                  return (
                    <tr key={d}>
                      <td className="nowrap">{clock(sch.divStart[d])}〜{clock(ownEnd)}</td>
                      <td><b>{name(s, M.divisions[d].catId)}</b></td>
                      <td className="n">{M.divisions[d].n}</td>
                      <td className="nowrap">{span(own)}</td>
                      <td className="nowrap small">{fin && M.detach[fin.task] ? `${clock(fin.start)} ${t('schCourt', { n: fin.court + 1 })} ${boutNo(fin)}` : ''}</td>
                    </tr>
                  );
                })}
                {finals.length > 0 && (
                  <tr><td className="nowrap">{clock(finals[0].start)}〜{clock(Math.max(...finals.map(b => b.end)))}</td><td colSpan={4}><b>{t('finalsHere', { n: finals.length })}</b> {span(finals)}</td></tr>
                )}
                {!divs.length && !finals.length && <tr><td colSpan={5} className="muted">{t('schEmpty')}</td></tr>}
              </tbody>
            </table>
          </div>
        );
      })}
      <p className="sheetfoot">{t('timesNote')}</p>
    </section>
  );
}

/** One court's bouts in order, with both sides, for the court table and the callers. */
export function BoutOrderSheets({ x, day, n, tt }: { x: SheetContext; day: Day; n: number; tt: DayTimetable }) {
  const { t, s } = x;
  const es = new Map(s.entries.map(e => [e.id, e]));
  return (
    <>
      {tt.M.courts.map((_, c) => {
        const on = tt.bouts.filter(b => b.court === c);
        if (!on.length) return null;
        return (
          <section key={c} className="sheet flow courtpage">
            <DayHead x={x} day={day} n={n} title={`${t('schCourt', { n: c + 1 })} ${t('sheetBoutOrder')}`} tt={tt} />
            <table className="ptable border">
              <thead><tr><th className="n">{t('colBoutNo')}</th><th>{t('colTime')}</th><th>{t('colCategory')}</th><th>{t('colRound')}</th><th>{t('colBlue')}</th><th>{t('colRed')}</th><th className="box">{t('colWinner')}</th></tr></thead>
              <tbody>
                {on.map(b => (
                  <tr key={b.task}>
                    <td className="n nowrap"><b>{boutNo(b)}</b></td>
                    <td className="nowrap">{clock(b.start)}</td>
                    <td className="nowrap">{name(s, b.catId)}</td>
                    <td className="nowrap">{roundText(b.label, t)}</td>
                    {b.label.kind === 'score'
                      ? <td colSpan={2} className="small">{t('scoreRow')}</td>
                      : <><td>{side(b.feeds[0], tt, x, es)}</td><td>{side(b.feeds[1], tt, x, es)}</td></>}
                    <td className="box" />
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="sheetfoot">{t('timesNote')}</p>
          </section>
        );
      })}
    </>
  );
}

/** Per club: each competitor's categories, courts, and first bout (number and time). */
export function ClubSheets({ x, days }: { x: SheetContext; days: { day: Day; n: number; tt: DayTimetable }[] }) {
  const { t, s } = x;
  const catOf = new Map(s.categories.map(c => [c.id, c]));
  type R = { e: Entry; dn: number; date: string; cat: string; court: number; catStart: number; first?: Bout; order?: number };
  const byClub = new Map<string, R[]>();
  for (const { day, n, tt } of days) {
    for (const e of s.entries) {
      const cid = s.assigned[e.id];
      const d = cid ? tt.M.index.get(cid) : undefined;
      if (e.withdrawn || d === undefined || tt.sch.divStart[d] < 0) continue;
      const c = catOf.get(cid)!;
      const draw = s.draws[cid];
      const order = c.format === 'score' && draw ? draw.slots.filter(Boolean).indexOf(e.id) + 1 : 0;
      const row: R = { e, dn: n, date: day.date, cat: c.name, court: tt.sch.courtOf[d], catStart: tt.sch.divStart[d], first: firstBout(tt, e.id), order: order || undefined };
      const clubs = [...new Set(e.athleteIds.map(id => x.athletes.get(id)?.club || ''))];
      for (const club of clubs) byClub.set(club, [...(byClub.get(club) ?? []), row]);
    }
  }
  const clubs = [...byClub.keys()].sort((a, b) => (a ? (b ? a.localeCompare(b, 'ja') : -1) : 1));
  const multi = days.length > 1;
  const head = days[0];
  return (
    <>
      {clubs.map(club => {
        const rows = byClub.get(club)!.sort((a, b) => a.dn - b.dn || (a.first?.start ?? a.catStart) - (b.first?.start ?? b.catStart));
        return (
          <section key={club || '-'} className="sheet flow">
            <header className="sheethead">
              <div className="tourn"><span>{s.settings.name || t('untitled')}</span><span>{!multi && head?.day.date}</span></div>
              <h1>{club || t('noClub')}<small> {t('sheetByClub')}</small></h1>
              <div className="meta">{days.map(({ day, n, tt }) => {
                const st = pubStatus(s, day, tt, t);
                return <span key={day.id}>{multi && `${t('day', { n })} `}{st.draft ? <span className="draft">{st.text}</span> : st.text} </span>;
              })}</div>
            </header>
            <table className="ptable">
              <thead><tr>{multi && <th>{t('colDay')}</th>}<th>{t('colName')}</th><th>{t('colCategory')}</th><th>{t('colCourt')}</th><th>{t('colCatStart')}</th><th>{t('colFirstBout')}</th></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={`${r.e.id}-${i}`}>
                    {multi && <td className="nowrap">{t('day', { n: r.dn })}</td>}
                    <td><b>{entryName(r.e, x.athletes)}</b>{r.e.type !== 'single' && <div className="small">{r.e.athleteIds.map(a => x.athletes.get(a)?.name).join('・')}</div>}</td>
                    <td>{r.cat}</td>
                    <td className="nowrap">{t('schCourt', { n: r.court + 1 })}</td>
                    <td className="nowrap">{clock(r.catStart)}</td>
                    <td className="nowrap">{r.first ? `${boutNo(r.first)} · ${clock(r.first.start)} · ${roundText(r.first.label, t)}` : r.order ? t('performNo', { n: r.order }) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="sheetfoot">{t('timesNote')}</p>
          </section>
        );
      })}
    </>
  );
}
