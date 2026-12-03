import { useEffect, useState } from 'react';
import type { BackupReply, FileInfo, State, StateReply } from '@court-flow/shared';
import { api } from '../src/api.ts';
import type { T } from '../src/i18n.ts';
import { BackupSection, RestoreSection } from './Backup.tsx';

/** The list of tournament records: start a new one, or open an earlier one; the backup and taking a copy back in. */
export function Records({ t, onClose, onSwitched, backup, setBackup, state, practice }: {
  t: T;
  state: State | null;
  /** The open record is a practice copy. */
  practice: boolean;
  backup: BackupReply | null;
  setBackup: (b: BackupReply) => void;
  onClose: () => void;
  /** Called before the switch is shown; returning false keeps the current one (unsaved edits). */
  onSwitched: (r: StateReply) => boolean;
}) {
  const [files, setFiles] = useState<FileInfo[] | null>(null);
  const [keep, setKeep] = useState(true);
  const [err, setErr] = useState('');

  const list = () => api.files().then(r => setFiles(r.files), () => setErr(t('diskFailed')));
  useEffect(() => { list(); }, [t]);

  const run = async (f: () => Promise<StateReply>) => {
    setErr('');
    try { onSwitched(await f()); } catch { setErr(t('diskFailed')); }
  };

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()} role="dialog" aria-label={t('records')}>
        <h2>{t('records')}</h2>
        <p className="muted small">{t('recordsHelp')}</p>
        <div className="card">
          <label className="check"><input type="checkbox" checked={keep} onChange={e => setKeep(e.target.checked)} /> {t('keepSettings')}</label>
          <button className="btn primary" onClick={() => { if (confirm(t('newConfirm'))) run(() => api.newFile(keep)); }}>{t('newTournament')}</button>
        </div>
        {err && <div className="msg err">{err}</div>}
        <ul className="files">
          {(files ?? []).map(f => (
            <li key={f.file}>
              <div className="grow">
                <b>{f.name || t('untitled')}</b>
                <div className="muted small">{t('started', { d: f.startedAt })} · {f.file}</div>
              </div>
              {f.practice && <span className="tag practice">{t('practiceTag')}</span>}
              {f.current
                ? <span className="tag">{t('current')}</span>
                : <button className="btn sm" onClick={() => run(() => api.openFile(f.file))}>{t('open')}</button>}
              {f.practice && !f.current && (
                <button className="btn sm" onClick={async () => {
                  if (!confirm(t('practiceTrashConfirm'))) return;
                  try { setFiles((await api.trash(f.file)).files); } catch { setErr(t('diskFailed')); }
                }}>{t('practiceTrash')}</button>
              )}
            </li>
          ))}
        </ul>
        {state && <PracticeSection t={t} state={state} practice={practice} onStart={(day, start) => run(() => api.practice(day, start))} />}
        <BackupSection t={t} b={backup} setB={setBackup} />
        <RestoreSection t={t} onAdded={list} />
        <div className="row end"><button className="btn" onClick={onClose}>{t('close')}</button></div>
      </div>
    </div>
  );
}

/** Make a practice copy of the tournament for the staff to practise on, and open it. */
function PracticeSection({ t, state, practice, onStart }: { t: T; state: State; practice: boolean; onStart: (day: string, start: number) => void }) {
  const [dayId, setDayId] = useState(state.days[0]?.id ?? '');
  const day = state.days.find(d => d.id === dayId) ?? state.days[0];
  const [time, setTime] = useState(day?.start || '09:00');
  const start = (() => { const m = /^(\d{1,2}):(\d{2})$/.exec(time); return m ? +m[1] * 3600 + +m[2] * 60 : null; })();
  return (
    <section className="card">
      <b>{t('practiceTitle')}</b>
      <p className="muted small">{t('practiceHelp')}</p>
      <div className="row">
        {state.days.length > 1 && (
          <select className="field narrow" style={{ width: 'auto' }} value={dayId} onChange={e => {
            setDayId(e.target.value);
            const d = state.days.find(x => x.id === e.target.value);
            if (d) setTime(d.start);
          }}>
            {state.days.map((d, i) => <option key={d.id} value={d.id}>{t('day', { n: i + 1 })}{d.date && ` ${d.date}`}</option>)}
          </select>
        )}
        <span className="small muted">{t('practiceFrom')}</span>
        <input className="field narrow" type="time" value={time} onChange={e => setTime(e.target.value)} />
        <button className="btn primary sm" disabled={start === null} onClick={() => { if (start !== null && confirm(t('practiceConfirm'))) onStart(day?.id ?? '', start); }}>
          {t(practice ? 'practiceAgain' : 'practiceStart')}
        </button>
      </div>
    </section>
  );
}
