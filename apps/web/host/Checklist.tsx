// The organiser's checklist: what the app can see for itself (entries, categories, draws, timetable,
// certificates, the backup), the medals to have ready, and the organiser's own list for before the day,
// the morning and afterwards, which they tick off, change and print.
import { useState } from 'react';
import {
  CHECK_TEXT_MAX, freshChecklist, MAX_CHECK_ITEMS, medalCount, PHASES,
  type Action, type BackupReply, type CheckItem, type Phase, type StateReply,
} from '@court-flow/shared';
import { failText, newId } from '../src/api.ts';
import type { Key, T } from '../src/i18n.ts';
import { printPage } from '../src/print.ts';

export type ChecklistGo = 'entries' | 'categories' | 'draw' | 'schedule' | 'print' | 'records';

const PHASE_KEY: Record<Phase, Key> = { before: 'clBefore', day: 'clDay', after: 'clAfter' };

/** The app's own list, in the language on screen. Ids are fixed so a tick on it can be kept. */
const DEFAULTS: [Phase, Key][] = [
  ['before', 'clD1'], ['before', 'clD2'], ['before', 'clD3'], ['before', 'clD4'], ['before', 'clD5'], ['before', 'clD6'],
  ['before', 'clD7'], ['before', 'clD8'], ['before', 'clD9'], ['before', 'clD10'],
  ['day', 'clD11'], ['day', 'clD12'], ['day', 'clD13'], ['day', 'clD14'], ['day', 'clD15'],
  ['after', 'clD16'], ['after', 'clD17'], ['after', 'clD18'], ['after', 'clD19'], ['after', 'clD20'],
];
export const defaultChecklist = (t: T): CheckItem[] => DEFAULTS.map(([phase, k], i) => ({ id: `d${i + 1}`, phase, text: t(k), done: false }));

export function ChecklistPage({ t, reply, act, backup, go }: {
  t: T; reply: StateReply; act: (...a: Action[]) => Promise<void>; backup: BackupReply | null; go: (p: ChecklistGo) => void;
}) {
  const s = reply.state;
  const items = s.checklist ?? defaultChecklist(t);
  const [edit, setEdit] = useState(false);
  const [adding, setAdding] = useState<Record<Phase, string>>({ before: '', day: '', after: '' });
  const [err, setErr] = useState('');
  const run = async (...a: Action[]) => {
    try { await act(...a); setErr(''); return true; } catch (e) { setErr(failText(e, t)); return false; }
  };
  const save = (next: CheckItem[]) => run({ t: 'checklist', items: next });
  const tick = (x: CheckItem) => (s.checklist ? run({ t: 'checked', id: x.id, done: !x.done }) : save(items.map(y => (y.id === x.id ? { ...y, done: !y.done } : y))));
  const add = async (phase: Phase) => {
    const text = adding[phase].trim();
    if (!text) return;
    if (await save([...items, { id: newId(), phase, text, done: false }])) setAdding({ ...adding, [phase]: '' });
  };
  const rename = (x: CheckItem, text: string) => {
    if (text.trim() && text.trim() !== x.text) void save(items.map(y => (y.id === x.id ? { ...y, text: text.trim() } : y)));
  };
  /** Moves an item up or down among those of its phase. */
  const move = (x: CheckItem, by: -1 | 1) => {
    const same = items.filter(y => y.phase === x.phase);
    const i = same.indexOf(x), j = i + by;
    if (j < 0 || j >= same.length) return;
    const other = same[j];
    void save(items.map(y => (y.id === x.id ? other : y.id === other.id ? x : y)));
  };

  // What the app can see for itself.
  const live = s.entries.filter(e => !e.withdrawn);
  const unassigned = live.filter(e => !s.assigned[e.id]).length;
  const sized = s.categories.filter(c => live.filter(e => s.assigned[e.id] === c.id).length >= 2);
  const locked = sized.filter(c => s.draws[c.id]?.locked).length;
  const published = s.days.filter(d => s.published[d.id] && !s.published[d.id].off).length;
  const auto: { ok: boolean; text: string; to: ChecklistGo }[] = [
    { ok: live.length > 0, text: live.length ? t('clAutoEntries', { n: live.length }) : t('clAutoNoEntries'), to: 'entries' },
    { ok: live.length > 0 && unassigned === 0, text: unassigned ? t('clAutoUnassigned', { n: unassigned }) : t('clAutoAssigned'), to: 'categories' },
    { ok: sized.length > 0 && locked === sized.length, text: t('clAutoDraws', { n: locked, m: sized.length }), to: 'draw' },
    { ok: published === s.days.length, text: t('clAutoPublished', { n: published, m: s.days.length }), to: 'schedule' },
    { ok: !!s.certificate, text: t(s.certificate ? 'clAutoCert' : 'clAutoNoCert'), to: 'print' },
    { ok: !!backup && backup.state !== 'off', text: t(backup && backup.state !== 'off' ? 'clAutoBackup' : 'clAutoNoBackup'), to: 'records' },
  ];
  const medals = medalCount(s, s.categories).all;
  const done = items.filter(x => x.done).length;

  return (
    <div className="checklist">
      <div className="noprint">
        <p className="help">{t('clHelp')}</p>
        <h3>{t('clAutoTitle')}</h3>
        <ul className="clauto">
          {auto.map((a, i) => (
            <li key={i} className={a.ok ? 'ok' : ''}>
              <span className="clmark">{a.ok ? '✓' : '・'}</span>
              <span className="grow">{a.text}</span>
              {!a.ok && <button className="btn sm ghost" onClick={() => go(a.to)}>{t('clGo')}</button>}
            </li>
          ))}
        </ul>
        <p className="small">{t('clMedals', { g: medals.gold, s: medals.silver, b: medals.bronze })} <span className="muted">{t('clMedalsNote')}</span></p>

        <div className="row">
          <h3 className="grow">{t('clListTitle', { n: done, m: items.length })}</h3>
          <button className={`btn sm${edit ? ' primary' : ''}`} onClick={() => setEdit(!edit)}>{t(edit ? 'clEditDone' : 'clEdit')}</button>
          <button className="btn sm" disabled={!done} onClick={() => { if (confirm(t('clClearConfirm'))) void save(freshChecklist(items)); }}>{t('clClear')}</button>
          <button className="btn sm" onClick={() => printPage(`${s.settings.name || t('untitled')}_${t('navChecklist')}`)}>{t('doPrint')}</button>
        </div>
        {err && <div className="msg err">{err}</div>}
        {PHASES.map(phase => {
          const mine = items.filter(x => x.phase === phase);
          return (
            <section key={phase} className="clphase">
              <h4>{t(PHASE_KEY[phase])}</h4>
              {mine.map((x, i) => (
                <div key={x.id} className={`clitem${x.done ? ' done' : ''}`}>
                  <label className="check grow">
                    <input type="checkbox" checked={x.done} onChange={() => void tick(x)} />
                    {edit
                      ? <input className="field" defaultValue={x.text} maxLength={CHECK_TEXT_MAX} aria-label={t('clItem')} onBlur={e => rename(x, e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                      : <span>{x.text}</span>}
                  </label>
                  {edit && (
                    <>
                      <button className="btn sm ghost" disabled={i === 0} onClick={() => move(x, -1)} aria-label={t('moveUp')}>↑</button>
                      <button className="btn sm ghost" disabled={i === mine.length - 1} onClick={() => move(x, 1)} aria-label={t('moveDown')}>↓</button>
                      <button className="btn sm ghost" onClick={() => void save(items.filter(y => y.id !== x.id))} aria-label={t('clRemove')}>✕</button>
                    </>
                  )}
                </div>
              ))}
              {edit && items.length < MAX_CHECK_ITEMS && (
                <div className="row">
                  <input className="field grow" value={adding[phase]} maxLength={CHECK_TEXT_MAX} placeholder={t('clAddPlaceholder')}
                    onChange={e => setAdding({ ...adding, [phase]: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') void add(phase); }} />
                  <button className="btn sm" disabled={!adding[phase].trim()} onClick={() => void add(phase)}>{t('clAdd')}</button>
                </div>
              )}
            </section>
          );
        })}
        {edit && s.checklist && (
          <p><button className="btn sm ghost" onClick={() => { if (confirm(t('clResetConfirm'))) void save(defaultChecklist(t)); }}>{t('clReset')}</button></p>
        )}
        <p className="muted small">{t('clCarry')}</p>
      </div>

      <section className="sheet flow clprint">
        <header className="sheethead">
          <div className="tourn"><span>{s.settings.name || t('untitled')}</span><span>{s.days.map(d => d.date).filter(Boolean).join('・')}</span></div>
          <h1>{t('navChecklist')}</h1>
          <div className="meta">{t('clMedals', { g: medals.gold, s: medals.silver, b: medals.bronze })}</div>
        </header>
        {PHASES.map(phase => (
          <div key={phase}>
            <h2 className="finalhead">{t(PHASE_KEY[phase])}</h2>
            <ul className="clsheet">
              {items.filter(x => x.phase === phase).map(x => <li key={x.id}><span className="box">{x.done ? '✓' : ''}</span>{x.text}</li>)}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );
}
