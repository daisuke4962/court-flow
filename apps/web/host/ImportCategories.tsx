import { useEffect, useState } from 'react';
import { checkCategory, type Action, type Category, type FileInfo, type State } from '@court-flow/shared';
import { api, newId } from '../src/api.ts';
import type { T } from '../src/i18n.ts';

/** Reads the categories of an earlier tournament: names and conditions only, never its athletes. */
export function ImportCategories({ t, state, act, onClose }: {
  t: T; state: State; act: (...a: Action[]) => Promise<void>; onClose: () => void;
}) {
  const [files, setFiles] = useState<FileInfo[] | null>(null);
  const [picked, setPicked] = useState<string>('');
  const [plan, setPlan] = useState<{ add: Category[]; skipped: number } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.files().then(r => setFiles(r.files.filter(f => !f.current))).catch(() => setErr(t('saveFailed')));
  }, [t]);

  const pick = async (file: string) => {
    setPicked(file); setPlan(null); setErr('');
    try {
      const r = await api.categoriesOf(file);
      const dayIds = new Set(state.days.map(d => d.id));
      const kept = [...state.categories];
      const add: Category[] = [];
      let skipped = 0;
      for (const c of r.categories) {
        // New ids; a day this tournament does not have becomes the first day.
        const next: Category = { ...c, id: newId(), dayId: dayIds.has(c.dayId) ? c.dayId : '' };
        const ps = checkCategory(next, kept, state.days);
        if (ps.length) { skipped++; continue; }
        kept.push(next);
        add.push(next);
      }
      setPlan({ add, skipped });
    } catch { setErr(t('saveFailed')); }
  };

  const run = async () => {
    if (!plan?.add.length) return;
    setBusy(true);
    try { await act({ t: 'categoriesAdded', categories: plan.add }); onClose(); }
    catch { setErr(t('saveFailed')); }
    finally { setBusy(false); }
  };

  return (
    <div className="modal-back">
      <div className="modal" role="dialog" aria-label={t('importCatTitle')}>
        <h2>{t('importCatTitle')}</h2>
        <p className="help">{t('importCatHelp')}</p>
        {files === null ? <p className="muted">…</p> : files.length === 0 ? <p className="muted">{t('noOtherFiles')}</p> : (
          <ul className="grouplist">
            {files.map(f => (
              <li key={f.file} className={picked === f.file ? 'on' : ''}>
                <span><b>{f.name || '—'}</b> <span className="muted small">{f.startedAt}</span></span>
                <span className="spacer" />
                <button className="btn sm" onClick={() => pick(f.file)}>{t('pick')}</button>
              </li>
            ))}
          </ul>
        )}
        {plan && (
          <div className="subcard">
            <b>{t('willImportCats', { n: plan.add.length, s: plan.skipped })}</b>
            {plan.add.length > 0 && <ul className="preview">{plan.add.map(c => <li key={c.id}>{c.name}</li>)}</ul>}
          </div>
        )}
        {err && <div className="msg err">{err}</div>}
        <div className="row end">
          <button className="btn" onClick={onClose}>{t('cancel')}</button>
          <button className="btn primary" disabled={busy || !plan?.add.length} onClick={run}>{t('doImportCats')}</button>
        </div>
      </div>
    </div>
  );
}
