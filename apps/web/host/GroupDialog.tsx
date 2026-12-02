import { useMemo, useState } from 'react';
import { checkEntry, entryName, TEAM_MAX, TEAM_MIN, type Action, type Entry, type EntryType, type State } from '@court-flow/shared';
import { ApiError, newId } from '../src/api.ts';
import type { T } from '../src/i18n.ts';

/** Makes or edits a poomsae pair or team: one entry with its members inside. */
export function GroupDialog({ t, state, entry, act, onClose }: {
  t: T; state: State; entry: Entry | null; act: (...a: Action[]) => Promise<void>; onClose: () => void;
}) {
  const [e, setE] = useState<Entry>(entry ?? {
    id: newId(), event: 'P', type: 'pair', athleteIds: [], label: '', categoryHint: '', withdrawn: false,
  });
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const byId = useMemo(() => new Map(state.athletes.map(a => [a.id, a])), [state.athletes]);

  const matches = useMemo(() => {
    const needle = q.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
    if (!needle) return [];
    return state.athletes
      .filter(a => !e.athleteIds.includes(a.id))
      .filter(a => [a.name, a.kana, a.club].some(v => v.normalize('NFKC').toLowerCase().replace(/\s+/g, '').includes(needle)))
      .slice(0, 12);
  }, [q, state.athletes, e.athleteIds]);

  const set = (patch: Partial<Entry>) => { setErr(''); setE(x => ({ ...x, ...patch })); };
  const max = e.type === 'pair' ? 2 : TEAM_MAX;

  const save = async () => {
    const next = { ...e, label: e.label.trim(), categoryHint: e.categoryHint.trim() };
    const problems = checkEntry(next, byId, state.entries);
    if (problems.includes('members')) { setErr(t('badMembers', { min: TEAM_MIN, max: TEAM_MAX })); return; }
    if (problems.includes('twice')) { setErr(t('aTwice')); return; }
    if (problems.length) { setErr(t('saveFailed')); return; }
    setBusy(true);
    try { await act({ t: 'entry', entry: next }); onClose(); }
    catch (x) { setErr(x instanceof ApiError && x.reply.error === 'stale' ? t('stale') : t('saveFailed')); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (!entry || !confirm(t('removeGroupConfirm', { name: entryName(entry, byId) }))) return;
    setBusy(true);
    try { await act({ t: 'entryRemoved', id: entry.id }); onClose(); } catch { setErr(t('saveFailed')); } finally { setBusy(false); }
  };

  return (
    <div className="modal-back">
      <div className="modal" role="dialog" aria-label={t(entry ? 'groupEdit' : 'groupNew')}>
        <h2>{t(entry ? 'groupEdit' : 'groupNew')}</h2>
        <div className="lbl">
          <span>{t('groupType')}</span>
          <div className="choice">
            {(['pair', 'team'] as EntryType[]).map(ty => (
              <button key={ty} type="button" className={e.type === ty ? 'on' : ''} aria-checked={e.type === ty} role="radio"
                onClick={() => set({ type: ty })}>{t(ty === 'pair' ? 'pair' : 'team')}</button>
            ))}
          </div>
        </div>
        <div className="grid">
          <label className="lbl"><span>{t('label')}</span>
            <input className="field" value={e.label} maxLength={120} onChange={x => set({ label: x.target.value })} /></label>
          <label className="lbl"><span>{t('categoryHint')}</span>
            <input className="field" value={e.categoryHint} maxLength={120} onChange={x => set({ categoryHint: x.target.value })} /></label>
        </div>
        <div className="lbl">
          <span>{t('members')} ({e.athleteIds.length}/{max})</span>
          <div className="chips">
            {e.athleteIds.map(id => (
              <span key={id} className="chip">
                {byId.get(id)?.name ?? '?'} <span className="muted small">{byId.get(id)?.club}</span>
                <button aria-label="×" onClick={() => set({ athleteIds: e.athleteIds.filter(x => x !== id) })}>×</button>
              </span>
            ))}
          </div>
          {e.athleteIds.length < max && (
            <>
              <input className="field" placeholder={t('addMember')} value={q} onChange={x => setQ(x.target.value)} />
              {q && (
                <ul className="picklist">
                  {matches.length === 0 && <li className="muted">{t('noMatch')}</li>}
                  {matches.map(a => (
                    <li key={a.id}><button onClick={() => { set({ athleteIds: [...e.athleteIds, a.id] }); setQ(''); }}>
                      {a.name} <span className="muted small">{a.club}</span></button></li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
        <label className="check"><input type="checkbox" checked={e.withdrawn} onChange={x => set({ withdrawn: x.target.checked })} /> {t('withdrawn')}</label>
        {err && <div className="msg err">{err}</div>}
        <div className="row">
          {entry && <button className="btn ghost" disabled={busy} onClick={remove}>{t('removeGroup')}</button>}
          <span className="spacer" />
          <button className="btn" onClick={onClose}>{t('cancel')}</button>
          <button className="btn primary" disabled={busy} onClick={save}>{t('save')}</button>
        </div>
      </div>
    </div>
  );
}
