import { useEffect, useState } from 'react';
import { useTournament } from '../src/api.ts';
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

type Page = 'settings' | 'entries' | 'categories' | 'draw' | 'schedule' | 'results' | 'devices' | 'print';
const PAGES: { id: Page; label: Key; ready: boolean }[] = [
  { id: 'settings', label: 'navSettings', ready: true },
  { id: 'entries', label: 'navEntries', ready: true },
  { id: 'categories', label: 'navCategories', ready: true },
  { id: 'draw', label: 'navDraw', ready: true },
  { id: 'schedule', label: 'navSchedule', ready: true },
  { id: 'results', label: 'navResults', ready: true },
  { id: 'devices', label: 'navDevices', ready: true },
  { id: 'print', label: 'navPrint', ready: true },
];

export function App() {
  const { t, lang, setLang } = useLang();
  const tour = useTournament();
  const [page, setPage] = useState<Page>(() => PAGES.find(p => location.hash.split('-')[0] === `#${p.id}`)?.id ?? 'settings');
  const [records, setRecords] = useState(false);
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
        <BackupBadge t={t} b={backup} onClick={() => setRecords(true)} />
        <button className="btn sm" onClick={() => setRecords(true)}>{t('records')}</button>
        <select className="lang" value={lang} onChange={e => setLang(e.target.value as Lang)} aria-label={t('language')}>
          {(Object.keys(LANG_NAMES) as Lang[]).map(l => <option key={l} value={l}>{LANG_NAMES[l]}</option>)}
        </select>
        {r && <span className="muted small">{t('version', { v: r.app })}</span>}
      </header>
      {tour.conn === 'offline' && <div className="banner err">{t('offline')}</div>}
      {r && r.skipped > 0 && <div className="banner warn">{t('skippedWarn', { n: r.skipped })}</div>}
      <div className="layout">
        <nav className="side">
          {PAGES.map(p => (
            <button key={p.id} className={`navbtn${page === p.id ? ' on' : ''}`} onClick={() => go(p.id)}>
              {t(p.label)}
            </button>
          ))}
        </nav>
        <main className="content">
          {!r ? null
            : page === 'settings' ? <SettingsPage key={r.file} t={t} reply={r} act={tour.act} onDirty={setDirty} />
            : page === 'entries' ? <EntriesPage key={r.file} t={t} reply={r} act={tour.act} />
            : page === 'categories' ? <CategoriesPage key={r.file} t={t} reply={r} act={tour.act} />
            : page === 'draw' ? <DrawPage key={r.file} t={t} reply={r} act={tour.act} />
            : page === 'schedule' ? <SchedulePage key={r.file} t={t} reply={r} act={tour.act} />
            : page === 'results' ? <ResultsPage key={r.file} t={t} reply={r} act={tour.act} />
            : page === 'devices' ? <DevicesPage key={r.file} t={t} reply={r} />
            : page === 'print' ? <PrintPage key={r.file} t={t} reply={r} act={tour.act} />
            : <p className="muted">{t('later')}</p>}
        </main>
      </div>
      {records && (
        <Records
          t={t}
          backup={backup}
          setBackup={setBackup}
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
