// The second copy of the record: where it goes (a USB stick, another drive), whether it is up to date,
// and taking a copy back in on another PC. The top bar shows the state all day.
import { useEffect, useRef, useState } from 'react';
import { BACKUP_FOLDER_NAME, type BackupDrive, type BackupReply } from '@court-flow/shared';
import { api, ApiError } from '../src/api.ts';
import type { T } from '../src/i18n.ts';

const gb = (n: number) => `${(n / 1e9).toFixed(1)} GB`;
const hhmm = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/** The backup's state, asked for again every few seconds while the page is open. */
export function useBackup(): [BackupReply | null, (b: BackupReply) => void] {
  const [b, setB] = useState<BackupReply | null>(null);
  useEffect(() => {
    let live = true;
    const ask = () => api.backup().then(r => { if (live) setB(r); }, () => {});
    ask();
    const id = setInterval(ask, 10000);
    return () => { live = false; clearInterval(id); };
  }, []);
  return [b, setB];
}

/** A small mark in the top bar: is the copy up to date? */
export function BackupBadge({ t, b, practice, onClick }: { t: T; b: BackupReply | null; practice?: boolean; onClick: () => void }) {
  if (!b) return null;
  const [cls, text] = practice && b.state !== 'off' ? ['idle', t('backupPractice')]
    : b.state === 'off' ? ['idle', t('backupOff')]
    : b.state === 'error' ? ['bad', t('backupError')]
    : b.state === 'ok' && b.at ? ['', t('backupOk', { t: hhmm(b.at) })]
    : ['', t('backupPending')];
  return <button className={`bbadge ${cls}`} onClick={onClick} title={b.dir}>{text}</button>;
}

const ERR: Record<string, 'backupBad' | 'backupOwn' | 'backupUnwritable'> = { backupBad: 'backupBad', backupOwn: 'backupOwn', backupUnwritable: 'backupUnwritable' };

/** In 大会の記録: choose the folder, see the state, copy now, stop. */
export function BackupSection({ t, b, setB }: { t: T; b: BackupReply | null; setB: (b: BackupReply) => void }) {
  const [drives, setDrives] = useState<BackupDrive[] | null>(null);
  const [dir, setDir] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.drives().then(r => {
      setDrives(r.drives);
      const d = r.drives.find(x => !x.system) ?? r.drives[0];
      if (d) setDir(d.root + BACKUP_FOLDER_NAME);
    }, () => setDrives([]));
  }, []);

  const run = async (f: () => Promise<BackupReply>) => {
    setErr(''); setBusy(true);
    try { setB(await f()); } catch (e) {
      setErr(e instanceof ApiError && ERR[e.reply.error] ? t(ERR[e.reply.error]) : t('diskFailed'));
    } finally { setBusy(false); }
  };
  const root = dir.slice(0, 3).toUpperCase();
  const onSystem = drives?.find(d => d.root === root)?.system;

  return (
    <section className="card">
      <b>{t('backupTitle')}</b>
      <p className="muted small">{t('backupHelp')}</p>
      {b && b.state !== 'off' ? (
        <>
          <div className="row">
            <span className="grow small" style={{ wordBreak: 'break-all' }}>{t('backupTo', { d: b.dir })}</span>
            <BackupBadge t={t} b={b} onClick={() => {}} />
          </div>
          {b.state === 'error' && <div className="msg err">{t('backupErrorHelp', { e: b.error ?? '' })}</div>}
          <div className="row">
            <button className="btn sm" disabled={busy} onClick={() => run(api.backupNow)}>{t('backupNow')}</button>
            <button className="btn sm" disabled={busy} onClick={() => { if (confirm(t('backupStopConfirm'))) run(() => api.setBackup('')); }}>{t('backupStop')}</button>
          </div>
        </>
      ) : (
        <>
          {drives && drives.length > 0 && (
            <div className="row">
              <span className="small muted">{t('backupDrive')}</span>
              <select className="field narrow" style={{ width: 'auto' }} value={drives.some(d => d.root === root) ? root : ''}
                onChange={e => setDir(e.target.value + BACKUP_FOLDER_NAME)}>
                {!drives.some(d => d.root === root) && <option value="">—</option>}
                {drives.map(d => <option key={d.root} value={d.root}>{d.root}{d.system ? `（${t('backupSystem')}）` : ''} {t('backupFree', { n: gb(d.free) })}</option>)}
              </select>
            </div>
          )}
          <div className="row">
            <span className="small muted">{t('backupFolder')}</span>
            <input className="field" style={{ flex: 1, minWidth: 0 }} value={dir} onChange={e => setDir(e.target.value)} />
            <button className="btn primary sm" disabled={busy || !dir.trim()} onClick={() => run(() => api.setBackup(dir))}>{t('backupSet')}</button>
          </div>
          {onSystem && <p className="warn-text small">{t('backupSameDrive')}</p>}
        </>
      )}
      {err && <div className="msg err">{err}</div>}
    </section>
  );
}

/** In 大会の記録: take in a record file from a backup folder; it joins the list, to be opened from there. */
export function RestoreSection({ t, onAdded }: { t: T; onAdded: () => void }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setMsg(null);
    try {
      const r = await api.importRecord(f);
      setMsg({ ok: true, text: r.same ? t('restoreSame') : t(r.renamed ? 'restoreRenamed' : 'restoreDone', { f: r.file }) });
      onAdded();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof ApiError && e.reply.error === 'notRecord' ? t('notRecord') : t('diskFailed') });
    } finally {
      if (input.current) input.current.value = '';
    }
  };
  return (
    <section className="card">
      <b>{t('restoreTitle')}</b>
      <p className="muted small">{t('restoreHelp')}</p>
      <div className="row">
        <button className="btn sm" onClick={() => input.current?.click()}>{t('restorePick')}</button>
        <input ref={input} type="file" accept=".jsonl" hidden onChange={e => pick(e.target.files?.[0])} />
      </div>
      {msg && <div className={msg.ok ? 'ok-text small' : 'msg err'}>{msg.text}</div>}
    </section>
  );
}
