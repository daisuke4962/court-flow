import { useMemo, useState } from 'react';
import { ageBaseDate, boutNo, dayTimetable, type Action, type Category, type Entry, type EventKind, type StateReply } from '@court-flow/shared';
import type { Key, T } from '../src/i18n.ts';
import { Seg } from './CategoryDialog.tsx';
import { categoriesCsv, clubResultsCsv, download, drawsCsv, entriesCsv, resultsCsv, winnersCsv } from './exports.ts';
import { printPage } from '../src/print.ts';
import { CertPrint } from './Certificates.tsx';
import { boutNumbers, ClubResultsSheets, ResultsSheet, WinnersSheet } from './ResultSheets.tsx';
import { BracketSheets, EntryListSheet, RoundRobinSheet, ScoreOrderSheet, type SheetContext } from './Sheets.tsx';
import { BoutOrderSheets, ClubSheets, CourtTimesSheet } from './TimeSheets.tsx';

type What = 'list' | 'draw' | 'times' | 'order' | 'clubs' | 'winners' | 'clubResults' | 'results' | 'certs';
const PRINT_NAME: Record<What, Key> = {
  draw: 'printDraws', list: 'printLists', times: 'printTimes', order: 'printOrder', clubs: 'printClubs', winners: 'printWinners', clubResults: 'printClubResults', results: 'printResults', certs: 'printCerts',
};
const HASHES: What[] = ['list', 'times', 'order', 'clubs', 'winners', 'clubResults', 'results', 'certs'];

/** Chooses what to print, shows it as pages, and prints it (the print dialog can also save a PDF). */
export function PrintPage({ t, reply, act, onDirty }: { t: T; reply: StateReply; act: (...a: Action[]) => Promise<void>; onDirty: (d: boolean) => void }) {
  const s = reply.state;
  const [what, setWhat] = useState<What>(() => HASHES.find(h => location.hash === `#print-${h}`) ?? 'draw');
  const [event, setEvent] = useState<'all' | EventKind>('all');
  const [day, setDay] = useState<string>('all');
  const [off, setOff] = useState<Set<string>>(new Set());
  const [pagePer, setPagePer] = useState(false);
  const [saved, setSaved] = useState('');
  const anyResults = Object.values(s.results).some(r => Object.keys(r).length > 0) || Object.values(s.scores).some(r => Object.keys(r).length > 0);
  // Results written into the brackets and sheets: on once there are any.
  const [fill, setFill] = useState(true);
  const withResults = fill && anyResults;

  const x: SheetContext = useMemo(() => {
    const members = new Map<string, Entry[]>();
    for (const e of s.entries) { const c = s.assigned[e.id]; if (c) members.set(c, [...(members.get(c) ?? []), e]); }
    const today = new Date().toISOString().slice(0, 10);
    return { t, s, athletes: new Map(s.athletes.map(a => [a.id, a])), members, on: ageBaseDate(s.settings, s.days, today) };
  }, [t, s]);

  // Each day's timetable (with bout numbers), for the timetable sheets and the numbers on brackets.
  const tts = useMemo(() => s.days.map((d, i) => ({ day: d, n: i + 1, tt: dayTimetable(s, d.id) })), [s]);
  const nos = useMemo(() => {
    const m = new Map<string, Map<string, string>>();
    for (const { tt } of tts) for (const b of tt?.bouts ?? []) {
      const key = b.label.kind === 'bout' ? `${b.label.round}-${b.label.match}` : b.label.kind === 'third' ? 'third' : null;
      if (!key) continue;
      if (!m.has(b.catId)) m.set(b.catId, new Map());
      m.get(b.catId)!.set(key, boutNo(b));
    }
    return m;
  }, [tts]);
  const allNos = useMemo(() => boutNumbers(tts), [tts]);
  const timetable = what === 'times' || what === 'order' || what === 'clubs';
  const daysIn = tts.filter(x => day === 'all' || x.day.id === day);
  const planned = daysIn.filter((x): x is typeof x & { tt: NonNullable<typeof x.tt> } => !!x.tt);
  const unplanned = daysIn.filter(x => !x.tt);
  const dayOf = (c: Category) => c.dayId || s.days[0]?.id;
  const shown = s.categories.filter(c => (event === 'all' || c.event === event) && (day === 'all' || dayOf(c) === day));
  const chosen = shown.filter(c => !off.has(c.id));
  const certs = what === 'certs';
  const resultSheet = what === 'winners' || what === 'clubResults' || what === 'results' || certs;
  const notDrawn = what === 'draw' || resultSheet ? chosen.filter(c => !s.draws[c.id]) : [];
  const drawn = chosen.filter(c => s.draws[c.id]);
  const drafts = what === 'draw' ? chosen.filter(c => s.draws[c.id] && !s.draws[c.id].locked) : [];
  const toggle = (id: string) => setOff(o => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const save = (kind: 'entries' | 'categories' | 'draws' | 'winners' | 'clubResults' | 'results') => {
    // The result files hold the categories chosen above.
    const [text, name]: [string, Key] = kind === 'entries' ? [entriesCsv(x), 'fileEntries'] : kind === 'categories' ? [categoriesCsv(x), 'fileCategories']
      : kind === 'draws' ? [drawsCsv(x), 'fileDraws'] : kind === 'winners' ? [winnersCsv(x, drawn), 'fileWinners'] : kind === 'clubResults' ? [clubResultsCsv(x, drawn), 'fileClubResults'] : [resultsCsv(x, drawn, allNos), 'fileResults'];
    setSaved(download(text, t(name), s, t));
  };

  return (
    <div className="printpage">
      <div className="noprint printctl">
        <div className="row">
          <Seg value={what} onChange={setWhat} options={[['draw', t('printDraws')], ['list', t('printLists')], ['times', t('printTimes')], ['order', t('printOrder')], ['clubs', t('printClubs')], ['winners', t('printWinners')], ['clubResults', t('printClubResults')], ['results', t('printResults')], ['certs', t('printCerts')]]} />
          {!timetable && <Seg value={event} onChange={setEvent} options={[['all', t('allEvents')], ['K', t('catK')], ['P', t('catP')]]} />}
          {s.days.length > 1 && (
            <select className="field narrow" value={day} onChange={e => setDay(e.target.value)}>
              <option value="all">{t('allDays')}</option>
              {s.days.map((d, i) => <option key={d.id} value={d.id}>{t('day', { n: i + 1 })}</option>)}
            </select>
          )}
          {(what === 'draw') && anyResults && <label className="check"><input type="checkbox" checked={fill} onChange={e => setFill(e.target.checked)} /> {t('fillResults')}</label>}
          {(what === 'list' || what === 'clubs' || what === 'clubResults') && <label className="check"><input type="checkbox" checked={pagePer} onChange={e => setPagePer(e.target.checked)} /> {t(what === 'list' ? 'onePerPage' : 'onePerClub')}</label>}
          <span className="spacer" />
          <button className="btn primary" disabled={timetable ? !planned.length : !chosen.length} onClick={() => printPage(`${s.settings.name || t('untitled')}_${t(PRINT_NAME[what])}`)}>{t('doPrint')}</button>
        </div>
        {!certs && <p className="help">{t(timetable ? 'printTimesHelp' : resultSheet ? 'printResultsHelp' : 'printHelp')}</p>}
        {timetable && unplanned.length > 0 && <p className="warn-text small">{t('noPlanDays', { days: unplanned.map(x => t('day', { n: x.n })).join('、') })}</p>}
        {!timetable && <details className="catpick">
          <summary>{t('chooseCats', { n: chosen.length, m: shown.length })}</summary>
          <div className="row">
            <button className="btn sm" onClick={() => setOff(new Set())}>{t('selectAll')}</button>
            <button className="btn sm" onClick={() => setOff(new Set(shown.map(c => c.id)))}>{t('selectNone')}</button>
          </div>
          <div className="catchecks">
            {shown.map(c => <label key={c.id} className="check"><input type="checkbox" checked={!off.has(c.id)} onChange={() => toggle(c.id)} /> {c.name}</label>)}
          </div>
        </details>}
        {!timetable && notDrawn.length > 0 && <p className="warn-text small">{t('notDrawnSkipped', { names: notDrawn.map(c => c.name).join('、') })}</p>}
        {!timetable && drafts.length > 0 && <p className="muted small">{t('draftsPrinted', { n: drafts.length })}</p>}
        <div className="row exportrow">
          <b>{t('exportCsv')}</b>
          <button className="btn sm" onClick={() => save('entries')}>{t('csvEntries')}</button>
          <button className="btn sm" onClick={() => save('categories')}>{t('csvCategories')}</button>
          <button className="btn sm" disabled={!Object.keys(s.draws).length} onClick={() => save('draws')}>{t('csvDraws')}</button>
          <button className="btn sm" disabled={!anyResults} onClick={() => save('winners')}>{t('csvWinners')}</button>
          <button className="btn sm" disabled={!anyResults} onClick={() => save('clubResults')}>{t('csvClubResults')}</button>
          <button className="btn sm" disabled={!anyResults} onClick={() => save('results')}>{t('csvResults')}</button>
        </div>
        {saved && <p className="ok-text small">{t('savedAs', { f: saved })}</p>}
      </div>

      {certs && <CertPrint x={x} cats={drawn} act={act} onDirty={onDirty} />}
      {!certs && <div className={`printroot${pagePer ? ' perpage' : ''}`}>
        {!timetable && !chosen.length && <p className="muted noprint">{t('nothingToPrint')}</p>}
        {timetable && !planned.length && <p className="muted noprint">{t('nothingToPrintTimes')}</p>}
        {what === 'times' && planned.map(({ day, n, tt }) => <CourtTimesSheet key={day.id} x={x} day={day} n={n} tt={tt} />)}
        {what === 'order' && planned.map(({ day, n, tt }) => <BoutOrderSheets key={day.id} x={x} day={day} n={n} tt={tt} />)}
        {what === 'clubs' && planned.length > 0 && <ClubSheets x={x} days={planned} />}
        {what === 'list' && chosen.map(c => <EntryListSheet key={c.id} c={c} x={x} />)}
        {what === 'winners' && drawn.length > 0 && <WinnersSheet x={x} cats={drawn} />}
        {what === 'clubResults' && drawn.length > 0 && <ClubResultsSheets x={x} cats={drawn} />}
        {what === 'results' && drawn.length > 0 && <ResultsSheet x={x} cats={drawn} nos={allNos} />}
        {what === 'draw' && chosen.map(c => {
          const d = s.draws[c.id];
          if (!d) return null;
          if (d.format === 'bracket') return <BracketSheets key={c.id} c={c} d={d} x={x} nos={nos.get(c.id)} results={withResults} />;
          if (d.format === 'roundRobin') return <RoundRobinSheet key={c.id} c={c} d={d} x={x} results={withResults} />;
          return <ScoreOrderSheet key={c.id} c={c} d={d} x={x} results={withResults} />;
        })}
      </div>}
    </div>
  );
}
