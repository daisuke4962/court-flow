import { useEffect, useState } from 'react';
import { awaitingAward, clock, receptionCounts, receptionRows } from '@court-flow/shared';
import { api, useTournament } from '../src/api.ts';
import { nowSec, runningDay, setPracticeOffset, useClock } from '../src/clock.ts';
import { LANG_NAMES, useLang, type Key, type Lang } from '../src/i18n.ts';
import { SettingsPage } from './Settings.tsx';
import { Records } from './Records.tsx';
import { BackupBadge, useBackup } from './Backup.tsx';
import { EntriesPage } from './Entries.tsx';
import { CategoriesPage } from './Categories.tsx';
import { DrawPage } from './Draw.tsx';
import { PrintPage } from './Print.tsx';
import { SchedulePage } from './Schedule.tsx';
import { ResultsPage } from './Results.tsx';
import { DevicesPage } from './Devices.tsx';
import { ReceptionPage } from './Reception.tsx';
import { AwardsPage } from './Awards.tsx';
import { CallsBar, MessagesDialog } from './Messages.tsx';
import { ChecklistPage, type ChecklistGo } from './Checklist.tsx';
import { IncidentDialog, IncidentsPage, newIncident } from './Incidents.tsx';
import type { Incident } from '@court-flow/shared';

type Page = 'settings' | 'checklist' | 'entries' | 'categories' | 'draw' | 'schedule' | 'reception' | 'results' | 'awards' | 'incidents' | 'devices' | 'print';
const PAGES: { id: Page; label: Key; ready: boolean }[] = [
  { id: 'settings', label: 'navSettings', ready: true },
  { id: 'checklist', label: 'navChecklist', ready: true },
  { id: 'entries', label: 'navEntries', ready: true },
  { id: 'categories', label: 'navCategories', ready: true },
  { id: 'draw', label: 'navDraw', ready: true },
  { id: 'schedule', label: 'navSchedule', ready: true },
  { id: 'reception', label: 'navReception', ready: true },
  { id: 'results', label: 'navResults', ready: true },
  { id: 'awards', label: 'navAwards', ready: true },
  { id: 'incidents', label: 'navIncidents', ready: true },
  { id: 'devices', label: 'navDevices', ready: true },
  { id: 'print', label: 'navPrint', ready: true },
];

export function App() {
  const { t, lang, setLang } = useLang();
  const tour = useTournament();
  const [page, setPage] = useState<Page>(() => PAGES.find(p => location.hash.split('-')[0] === `#${p.id}`)?.id ?? 'settings');
  const [records, setRecords] = useState(false);
  const [messages, setMessages] = useState(false);
  const [incident, setIncident] = useState<Incident | null>(null);
  const [backup, setBackup] = useBackup();
  // A page with unsaved edits says so here, so the app can warn before they are lost.
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const r = tour.reply;
  const practice = r?.practice ?? null;
  // Set while rendering, not after: the pages below (keyed by the record) start their clocks from it.
  setPracticeOffset(practice?.offset ?? 0);
  useClock(15000);
  const now = nowSec();
  const backToReal = async () => {
    if (!practice || !confirm(t('practiceBackConfirm'))) return;
    if (dirty && !confirm(t('unsaved'))) return;
    try { setDirty(false); tour.set(await api.openFile(practice.of)); } catch { alert(t('diskFailed')); }
  };
  // Weights outside their category on the day under way, until HQ deals with them.
  const today = r ? runningDay(r.state) : null;
  const offWeights = r && today && r.state.settings.weighIn ? receptionCounts(receptionRows(r.state, today.id)).off : 0;
  // Categories over and waiting for their award, that day.
  const toAward = r && today ? awaitingAward(r.state, r.state.categories.filter(c => (c.dayId || r.state.days[0].id) === today.id)).length : 0;
  const go = (p: Page) => {
    if (p !== page && dirty && !confirm(t('unsaved'))) return;
    setDirty(false);
    setPage(p);
  };

  return (
    <div className="host">
      <header className="topbar">
        <b className="brand">{t('appTitle')}</b>
        <span className="tname">{r ? (r.state.settings.name || t('untitled')) : ''}</span>
        <span className="spacer" />
        <BackupBadge t={t} b={backup} practice={!!practice} onClick={() => setRecords(true)} />
        {r && <button className="btn sm" onClick={() => setMessages(true)}>📢 {t('msgButton')}{r.state.notices.length > 0 && ` (${r.state.notices.length})`}</button>}
        <button className="btn sm" onClick={() => setRecords(true)}>{t('records')}</button>
        <select className="lang" value={lang} onChange={e => setLang(e.target.value as Lang)} aria-label={t('language')}>
          {(Object.keys(LANG_NAMES) as Lang[]).map(l => <option key={l} value={l}>{LANG_NAMES[l]}</option>)}
        </select>
        {r && <span className="muted small">{t('version', { v: r.app })}</span>}
      </header>
      {practice && (
        <div className="practicebar">
          <b>{t('practiceOn')}</b>
          <span>{t('practiceClock', { t: clock(now) })}</span>
          <span className="spacer" />
          <button className="btn sm" onClick={backToReal}>{t('practiceBack')}</button>
        </div>
      )}
      {tour.conn === 'offline' && <div className="banner err">{t('offline')}</div>}
      {r && r.skipped > 0 && <div className="banner warn">{t('skippedWarn', { n: r.skipped })}</div>}
      {r && <CallsBar t={t} s={r.state} now={now} act={tour.act} onRecord={c => setIncident(newIncident(r.state, c))} />}
      <div className="layout">
        <nav className="side">
          {/* Stays in view while the page scrolls. */}
          <div className="sideinner">
          {PAGES.map(p => (
            <button key={p.id} className={`navbtn${page === p.id ? ' on' : ''}`} onClick={() => go(p.id)}>
              {t(p.label)}
              {p.id === 'reception' && offWeights > 0 && <span className="warn-dot bad" title={t('recCountOff', { n: offWeights })}>{offWeights}</span>}
              {p.id === 'awards' && toAward > 0 && <span className="warn-dot" title={t('awWaiting', { n: toAward })}>{toAward}</span>}
            </button>
          ))}
          </div>
        </nav>
        <main className="content">
          {!r ? null
            : page === 'settings' ? <SettingsPage key={r.file} t={t} reply={r} act={tour.act} onDirty={setDirty} />
            : page === 'checklist' ? <ChecklistPage key={r.file} t={t} reply={r} act={tour.act} backup={backup} go={(p: ChecklistGo) => {
              if (p === 'records') setRecords(true);
              else { if (p === 'print') location.hash = '#print-certs'; go(p); }
            }} />
            : page === 'entries' ? <EntriesPage key={r.file} t={t} reply={r} act={tour.act} />
            : page === 'categories' ? <CategoriesPage key={r.file} t={t} reply={r} act={tour.act} />
            : page === 'draw' ? <DrawPage key={r.file} t={t} reply={r} act={tour.act} />
            : page === 'schedule' ? <SchedulePage key={r.file} t={t} reply={r} act={tour.act} />
            : page === 'reception' ? <ReceptionPage key={r.file} t={t} reply={r} act={tour.act} />
            : page === 'results' ? <ResultsPage key={r.file} t={t} reply={r} act={tour.act} />
            : page === 'awards' ? <AwardsPage key={r.file} t={t} reply={r} act={tour.act} />
            : page === 'incidents' ? <IncidentsPage key={r.file} t={t} reply={r} act={tour.act} />
            : page === 'devices' ? <DevicesPage key={r.file} t={t} reply={r} act={tour.act} onDirty={setDirty} />
            : page === 'print' ? <PrintPage key={r.file} t={t} reply={r} act={tour.act} onDirty={setDirty} />
            : <p className="muted">{t('later')}</p>}
        </main>
      </div>
      {incident && r && <IncidentDialog t={t} s={r.state} start={incident} act={tour.act} onClose={() => setIncident(null)} />}
      {messages && r && <MessagesDialog t={t} s={r.state} act={tour.act} onClose={() => setMessages(false)} />}
      {records && (
        <Records
          t={t}
          backup={backup}
          setBackup={setBackup}
          state={r?.state ?? null}
          practice={!!practice}
          onClose={() => setRecords(false)}
          onSwitched={rep => {
            if (dirty && !confirm(t('unsaved'))) return false;
            setDirty(false);
            tour.set(rep);
            setRecords(false);
            return true;
          }}
        />
      )}
    </div>
  );
}
