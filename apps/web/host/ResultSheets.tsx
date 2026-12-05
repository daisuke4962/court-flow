// Results, printed and saved: the prize winners of each category (for the awards), and every bout's
// result (for the report after the tournament). The same rows feed the sheets and the CSV files.
import {
  boutKey, categoryBouts, categoryDone, clock, entryName, placings,
  type Category, type DayTimetable, type Entry,
} from '@court-flow/shared';
import type { T } from '../src/i18n.ts';
import { METHOD_KEY, METHOD_SHORT, roundText } from '../src/names.ts';
import { clubText, type SheetContext } from './Sheets.tsx';

/** Bout numbers ("2-15") of every day's timetable, keyed "catId|boutKey". */
export function boutNumbers(tts: { tt: DayTimetable | null }[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const { tt } of tts) for (const b of tt?.bouts ?? []) m.set(`${b.catId}|${boutKey(tt!.M.tasks[b.task])}`, `${b.court + 1}-${b.no}`);
  return m;
}

export type CatStatus = 'done' | 'going' | 'notYet';

export function catStatus(x: SheetContext, c: Category): CatStatus {
  if (categoryDone(x.s, c.id)) return 'done';
  const started = c.format === 'score' ? Object.keys(x.s.scores[c.id] ?? {}).length > 0 : Object.keys(x.s.results[c.id] ?? {}).length > 0;
  return started ? 'going' : 'notYet';
}

export const STATUS_KEY = { done: 'resDoneTag', going: 'resGoingTag', notYet: 'resNotYetTag' } as const;

/** The prize places of a category (3rd and above), each with its entry. */
export function winners(x: SheetContext, c: Category): { place: number; e: Entry | undefined }[] {
  const es = new Map((x.members.get(c.id) ?? []).map(e => [e.id, e]));
  return placings(x.s, c.id).filter(p => p.place <= 3).map(p => ({ place: p.place, e: es.get(p.entryId) }));
}

/** The athletes of a pair or team, by name, when the entry has a name of its own. */
export function memberNames(e: Entry, x: SheetContext): string {
  if (e.athleteIds.length < 2) return '';
  const m = e.athleteIds.map(id => x.athletes.get(id)?.name ?? '?').join('・');
  return m === entryName(e, x.athletes) ? '' : m;
}

export interface BoutLine {
  no: string;
  round: string;
  sides: (Entry | undefined)[];
  winner?: Entry;
  /** The way it was won, in words, and its short mark. */
  method: string;
  short: string;
  score: string;
  end: string;
}

/** A category's bouts in order, with their results so far. */
export function boutLines(x: SheetContext, c: Category, nos: Map<string, string>): BoutLine[] {
  const { t } = x;
  const es = new Map((x.members.get(c.id) ?? []).map(e => [e.id, e]));
  const kyorugi = c.event === 'K';
  return (categoryBouts(x.s, c.id)?.bouts ?? []).map(b => {
    const r = b.result;
    return {
      no: nos.get(`${c.id}|${b.key}`) ?? '',
      round: roundText(b.label, t),
      sides: b.sides.map(id => (id ? es.get(id) : undefined)),
      winner: r ? es.get(r.winner) : undefined,
      method: r && kyorugi ? t(METHOD_KEY[r.method]) : '',
      short: r && kyorugi ? METHOD_SHORT[r.method] : '',
      score: r?.score ?? '',
      end: r ? clock(r.at) : '',
    };
  });
}

/** A score category's performers in order, with their scores and places. */
export function scoreLines(x: SheetContext, c: Category) {
  const es = new Map((x.members.get(c.id) ?? []).map(e => [e.id, e]));
  const d = x.s.draws[c.id];
  const sc = x.s.scores[c.id] ?? {};
  const places = new Map(placings(x.s, c.id).map(p => [p.entryId, p.place]));
  const ids = (d?.slots ?? []).filter((id): id is string => !!id && es.has(id));
  return ids.map((id, i) => ({ order: i + 1, e: es.get(id)!, score: sc[id]?.score ?? null, place: places.get(id) ?? null, end: sc[id] ? clock(sc[id].at) : '' }));
}

function ResultHead({ x, title, sub }: { x: SheetContext; title: string; sub?: string }) {
  const { t, s } = x;
  const dates = s.days.map(d => d.date).filter(Boolean).join('・');
  return (
    <header className="sheethead">
      <div className="tourn"><span>{s.settings.name || t('untitled')}</span><span>{dates}</span></div>
      <h1>{title}</h1>
      {sub && <div className="meta">{sub}</div>}
    </header>
  );
}

const nameOf = (e: Entry | undefined, x: SheetContext) => (e ? entryName(e, x.athletes) : '');

/** The prize winners of the chosen categories, for the awards. Categories not over yet say so. */
export function WinnersSheet({ x, cats }: { x: SheetContext; cats: Category[] }) {
  const { t } = x;
  const left = cats.filter(c => catStatus(x, c) !== 'done').length;
  return (
    <section className="sheet flow">
      <ResultHead x={x} title={t('sheetWinners')} sub={left ? t('winnersNotOver', { n: left }) : t('winnersAllOver')} />
      <table className="ptable">
        <thead><tr><th>{t('colCategory')}</th><th className="cell">{t('colPlace')}</th><th>{t('colName')}</th><th>{t('colClub')}</th></tr></thead>
        <tbody>
          {cats.map(c => {
            const st = catStatus(x, c);
            const ws = winners(x, c);
            const head = (n: number) => (
              <td rowSpan={n}><b>{c.name}</b>{st !== 'done' && <div className="small"><span className="draft">{t(STATUS_KEY[st])}</span></div>}</td>
            );
            if (!ws.length) return <tr key={c.id}>{head(1)}<td className="cell" /><td className="muted">{t('winnersNone')}</td><td /></tr>;
            return ws.map((w, i) => (
              <tr key={`${c.id}-${i}`}>
                {i === 0 && head(ws.length)}
                <td className="cell"><b>{t('placeN', { n: w.place })}</b></td>
                <td><b>{nameOf(w.e, x)}</b>{w.e && memberNames(w.e, x) && <div className="small">{memberNames(w.e, x)}</div>}</td>
                <td>{w.e ? clubText(w.e, x.athletes) : ''}</td>
              </tr>
            ));
          })}
        </tbody>
      </table>
    </section>
  );
}

/** Every bout's result, category by category, for the report after the tournament. */
export function ResultsSheet({ x, cats, nos }: { x: SheetContext; cats: Category[]; nos: Map<string, string> }) {
  const { t } = x;
  const side = (e: Entry | undefined, won: boolean) => (e
    ? <>{won ? <b>{nameOf(e, x)}</b> : nameOf(e, x)}<div className="small">{clubText(e, x.athletes)}</div></>
    : <span className="muted">{t('sideTbd')}</span>);
  return (
    <section className="sheet flow">
      <ResultHead x={x} title={t('sheetResults')} />
      {cats.map(c => {
        const st = catStatus(x, c);
        const ws = winners(x, c);
        return (
          <div key={c.id} className="resblock">
            <h2 className="finalhead">{c.name}{st !== 'done' && <span className="draft">{t(STATUS_KEY[st])}</span>}</h2>
            {c.format === 'score' ? (
              <table className="ptable">
                <thead><tr><th className="n">{t('colOrder')}</th><th>{t('colName')}</th><th>{t('colClub')}</th><th className="score">{t('colScore')}</th><th className="cell">{t('colPlace')}</th></tr></thead>
                <tbody>
                  {scoreLines(x, c).map(l => (
                    <tr key={l.e.id} className={l.e.withdrawn ? 'off' : ''}>
                      <td className="n">{l.order}</td><td><b>{nameOf(l.e, x)}</b></td><td>{clubText(l.e, x.athletes)}</td>
                      <td className="score">{l.score ?? ''}</td><td className="cell">{l.place ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="ptable">
                <thead><tr>
                  <th className="n">{t('colBoutNo')}</th><th>{t('colRound')}</th><th>{t('colBlue')}</th><th>{t('colRed')}</th>
                  <th>{t('colWinner')}</th><th>{t('resMethod')}</th><th>{t(c.event === 'K' ? 'resScore' : 'colScore')}</th><th>{t('colEnd')}</th>
                </tr></thead>
                <tbody>
                  {boutLines(x, c, nos).map((l, i) => (
                    <tr key={i}>
                      <td className="n">{l.no}</td><td>{l.round}</td>
                      <td>{side(l.sides[0], !!l.winner && l.winner === l.sides[0])}</td>
                      <td>{side(l.sides[1], !!l.winner && l.winner === l.sides[1])}</td>
                      <td>{l.winner ? <b>{nameOf(l.winner, x)}</b> : ''}</td>
                      <td>{l.short}</td><td>{l.score}</td><td>{l.end}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {ws.length > 0 && <p className="placeline">{ws.map((w, i) => <span key={i}><b>{t('placeN', { n: w.place })}</b> {nameOf(w.e, x)}（{w.e ? clubText(w.e, x.athletes) : ''}）</span>)}</p>}
          </div>
        );
      })}
      <p className="sheetfoot">{t('resultsFoot')}</p>
    </section>
  );
}

export interface ClubRow { c: Category; e: Entry; place: number | null; st: CatStatus }
export interface ClubResult { club: string; rows: ClubRow[]; gold: number; silver: number; bronze: number }

/**
 * Each club's competitors in the given categories with how they placed, and its medals (one a prize
 * place, per entry: a pair is one medal). A pair from two clubs counts for both. Clubs with the most
 * golds first, then silvers, then bronzes, then by name.
 */
export function clubResults(x: SheetContext, cats: Category[]): ClubResult[] {
  const by = new Map<string, ClubResult>();
  for (const c of cats) {
    const st = catStatus(x, c);
    const places = new Map(placings(x.s, c.id).map(p => [p.entryId, p.place]));
    for (const e of x.members.get(c.id) ?? []) {
      if (e.withdrawn) continue;
      const place = places.get(e.id) ?? null;
      for (const club of new Set(e.athleteIds.map(id => x.athletes.get(id)?.club ?? ''))) {
        const r = by.get(club) ?? { club, rows: [], gold: 0, silver: 0, bronze: 0 };
        r.rows.push({ c, e, place, st });
        if (place === 1) r.gold++; else if (place === 2) r.silver++; else if (place === 3) r.bronze++;
        by.set(club, r);
      }
    }
  }
  return [...by.values()].sort((a, b) => b.gold - a.gold || b.silver - a.silver || b.bronze - a.bronze
    || (a.club ? (b.club ? a.club.localeCompare(b.club, 'ja') : -1) : 1));
}

/** How a competitor did, in words: "1位", or "出場" once the category is over, or how far it has got. */
export const clubPlaceText = (t: SheetContext['t'], r: ClubRow) =>
  r.place !== null ? t('placeN', { n: r.place }) : r.st === 'done' ? t('crTookPart') : t(STATUS_KEY[r.st]);

/** The medal table, then a page per club with each competitor's result. */
export function ClubResultsSheets({ x, cats }: { x: SheetContext; cats: Category[] }) {
  const { t } = x;
  const all = clubResults(x, cats);
  const left = cats.filter(c => catStatus(x, c) !== 'done').length;
  const sub = left ? t('winnersNotOver', { n: left }) : t('winnersAllOver');
  return (
    <>
      <section className="sheet flow courtpage">
        <ResultHead x={x} title={t('crMedalTable')} sub={sub} />
        <table className="ptable">
          <thead><tr><th>{t('colClub')}</th><th className="cell">{t('crGold')}</th><th className="cell">{t('crSilver')}</th><th className="cell">{t('crBronze')}</th><th className="cell">{t('crTotal')}</th><th className="cell">{t('crEntries')}</th></tr></thead>
          <tbody>
            {all.map(r => (
              <tr key={r.club || '-'}>
                <td><b>{r.club || t('noClub')}</b></td>
                <td className="cell">{r.gold || ''}</td><td className="cell">{r.silver || ''}</td><td className="cell">{r.bronze || ''}</td>
                <td className="cell"><b>{r.gold + r.silver + r.bronze || ''}</b></td>
                <td className="cell">{r.rows.length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {all.map(r => (
        <section key={r.club || '-'} className="sheet flow">
          <ResultHead x={x} title={`${r.club || t('noClub')}`} sub={`${t('crByClub')} · ${t('crMedals', { g: r.gold, s: r.silver, b: r.bronze })}`} />
          <table className="ptable">
            <thead><tr><th>{t('colCategory')}</th><th>{t('colName')}</th><th className="cell">{t('colPlace')}</th></tr></thead>
            <tbody>
              {[...r.rows].sort((a, b) => (a.place ?? 99) - (b.place ?? 99) || cats.indexOf(a.c) - cats.indexOf(b.c)).map((row, i) => (
                <tr key={`${row.e.id}-${i}`}>
                  <td>{row.c.name}</td>
                  <td><b>{nameOf(row.e, x)}</b>{memberNames(row.e, x) && <div className="small">{memberNames(row.e, x)}</div>}</td>
                  <td className="cell nowrap">{row.place !== null && row.place <= 3 ? <b>{clubPlaceText(t, row)}</b> : row.st === 'done' ? clubPlaceText(t, row) : <span className="draft">{clubPlaceText(t, row)}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </>
  );
}
