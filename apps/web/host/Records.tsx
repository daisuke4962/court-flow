import { useEffect, useState } from 'react';
import type { BackupReply, FileInfo, StateReply } from '@court-flow/shared';
import { api } from '../src/api.ts';
import type { T } from '../src/i18n.ts';
import { BackupSection, RestoreSection } from './Backup.tsx';

/** The list of tournament records: start a new one, or open an earlier one; the backup and taking a copy back in. */
export function Records({ t, onClose, onSwitched, backup, setBackup }: {
  t: T;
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
              {f.current
                ? <span className="tag">{t('current')}</span>
                : <button className="btn sm" onClick={() => run(() => api.openFile(f.file))}>{t('open')}</button>}
            </li>
          ))}
        </ul>
        <BackupSection t={t} b={backup} setB={setBackup} />
        <RestoreSection t={t} onAdded={list} />
        <div className="row end"><button className="btn" onClick={onClose}>{t('close')}</button></div>
      </div>
    </div>
  );
}
