// Who does what on the day: a table the organiser fills in (role, what they do there, name, hours, a
// note) and saves, and the printed list, role by role. Each role's printed card names its people too.
import { useState } from 'react';
import {
  DUTY_NAME_MAX, DUTY_NOTE_MAX, DUTY_ROLES, dutyOrder, isTime, MAX_DUTIES,
  type Action, type Duty, type DutyRole, type State,
} from '@court-flow/shared';
import { failText, newId } from '../src/api.ts';
import type { Key, T } from '../src/i18n.ts';

const ROLE_KEY: Record<DutyRole, Key> = { hq: 'rosHq', court: 'rosCourt', waiting: 'staffWaiting', reception: 'staffReception', awards: 'staffAwards', other: 'rosOther' };

export const roleText = (t: T, d: Pick<Duty, 'role' | 'court'>) => (d.role === 'court' ? t('schCourt', { n: d.court }) : t(ROLE_KEY[d.role]));
export const hoursText = (d: Pick<Duty, 'from' | 'to'>) => (d.from || d.to ? `${d.from}〜${d.to}` : '');

const blank = (): Duty => ({ id: newId(), dayId: '', role: 'court', court: 1, task: '', name: '', from: '', to: '', note: '' });
const empty = (d: Duty) => !d.name.trim() && !d.task.trim() && !d.note.trim();
/** What is wrong with a row, if anything (a row left empty is simply dropped). */
const rowProblem = (d: Duty): Key | null =>
  empty(d) ? null : !d.name.trim() ? 'rosNeedName'
    : (d.from && !isTime(d.from)) || (d.to && !isTime(d.to)) || (d.from && d.to && d.to <= d.from) ? 'rosBadHours' : null;

export function RosterEditor({ t, s, act, onDirty }: { t: T; s: State; act: (...a: Action[]) => Promise<void>; onDirty: (d: boolean) => void }) {
  const [draft, setDraftRaw] = useState<Duty[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const setDraft = (d: Duty[] | null) => { setDraftRaw(d); onDirty(d !== null); };
  const rows = draft ?? (s.roster.length ? s.roster : [blank()]);
  const change = (id: string, p: Partial<Duty>) => setDraft(rows.map(d => (d.id === id ? { ...d, ...p } : d)));
  const courts = Math.max(1, ...s.days.map(d => d.courts));
  const bad = rows.some(d => rowProblem(d));
  const save = async () => {
    if (!draft || bad) return;
    setBusy(true);
    try { await act({ t: 'roster', duties: draft.filter(d => !empty(d)) }); setDraft(null); setErr(''); } catch (e) { setErr(failText(e, t)); } finally { setBusy(false); }
  };

  return (
    <div className="subcard roster">
      <p className="help">{t('rosHelp')}</p>
      <div className="tablewrap">
        <table className="table rostable">
          <thead>
            <tr>
              {s.days.length > 1 && <th>{t('incDay')}</th>}
              <th>{t('rosRole')}</th><th>{t('rosTask')}</th><th>{t('colName')}</th><th>{t('rosHours')}</th><th>{t('rosNote')}</th><th />
            </tr>
          </thead>
          <tbody>
            {rows.map(d => {
              const why = rowProblem(d);
              return (
                <tr key={d.id} className={why ? 'bad' : ''} title={why ? t(why) : ''}>
                  {s.days.length > 1 && (
                    <td><select className="field narrow" value={d.dayId} onChange={e => change(d.id, { dayId: e.target.value })} aria-label={t('incDay')}>
                      <option value="">{t('rosAllDays')}</option>
                      {s.days.map((x, i) => <option key={x.id} value={x.id}>{t('day', { n: i + 1 })}</option>)}
                    </select></td>
                  )}
                  <td className="nowrap">
                    <select className="field narrow" value={d.role} aria-label={t('rosRole')}
                      onChange={e => { const role = e.target.value as DutyRole; change(d.id, { role, court: role === 'court' ? d.court || 1 : 0 }); }}>
                      {DUTY_ROLES.map(r => <option key={r} value={r}>{t(ROLE_KEY[r])}</option>)}
                    </select>
                    {d.role === 'court' && (
                      <select className="field narrow" value={d.court} onChange={e => change(d.id, { court: Number(e.target.value) })} aria-label={t('rosCourt')}>
                        {Array.from({ length: courts }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                      </select>
                    )}
                  </td>
                  <td><input className="field" value={d.task} maxLength={DUTY_NAME_MAX} placeholder={t('rosTaskPlaceholder')} onChange={e => change(d.id, { task: e.target.value })} aria-label={t('rosTask')} /></td>
                  <td><input className="field" value={d.name} maxLength={DUTY_NAME_MAX} onChange={e => change(d.id, { name: e.target.value })} aria-label={t('colName')} /></td>
                  <td className="nowrap">
                    <input className="field narrow" type="time" value={d.from} onChange={e => change(d.id, { from: e.target.value })} aria-label={t('rosFrom')} />
                    〜
                    <input className="field narrow" type="time" value={d.to} onChange={e => change(d.id, { to: e.target.value })} aria-label={t('rosTo')} />
                  </td>
                  <td><input className="field" value={d.note} maxLength={DUTY_NOTE_MAX} onChange={e => change(d.id, { note: e.target.value })} aria-label={t('rosNote')} /></td>
                  <td><button className="btn sm ghost" onClick={() => setDraft(rows.filter(x => x.id !== d.id))} aria-label={t('clRemove')}>✕</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="row">
        <button className="btn sm" disabled={rows.length >= MAX_DUTIES} onClick={() => setDraft([...rows, { ...blank(), ...(rows.length ? { role: rows[rows.length - 1].role, court: rows[rows.length - 1].court, dayId: rows[rows.length - 1].dayId } : {}) }])}>＋ {t('rosAdd')}</button>
        <span className="spacer" />
        {bad && <span className="warn-text small">{t('rosFix')}</span>}
        {draft && <button className="btn" onClick={() => setDraft(null)}>{t('cancel')}</button>}
        <button className="btn primary" disabled={!draft || bad || busy} onClick={save}>{t('save')}</button>
      </div>
      {err && <div className="msg err">{err}</div>}
    </div>
  );
}

/** The printed list: a page per day when there are several, role by role. */
export function RosterSheets({ t, s }: { t: T; s: State }) {
  const days = s.days.length > 1 ? s.days.map((d, i) => ({ id: d.id as string | null, title: `${t('day', { n: i + 1 })}${d.date ? ` ${d.date}` : ''}` })) : [{ id: null, title: s.days[0]?.date ?? '' }];
  return (
    <div className="printroot">
      {days.map(day => {
        const rows = s.roster.filter(d => day.id === null || d.dayId === '' || d.dayId === day.id).sort(dutyOrder);
        return (
          <section key={day.id ?? 'all'} className="sheet flow courtpage">
            <header className="sheethead">
              <div className="tourn"><span>{s.settings.name || t('untitled')}</span><span>{day.title}</span></div>
              <h1>{t('rosTitle')}</h1>
              <div className="meta">{t('rosCount', { n: new Set(rows.map(d => d.name)).size })}</div>
            </header>
            <table className="ptable">
              <thead><tr><th>{t('rosRole')}</th><th>{t('rosTask')}</th><th>{t('colName')}</th><th>{t('rosHours')}</th><th>{t('rosNote')}</th></tr></thead>
              <tbody>
                {rows.map((d, i) => {
                  const first = i === 0 || roleText(t, rows[i - 1]) !== roleText(t, d);
                  return (
                    <tr key={d.id} className={first ? 'rosfirst' : ''}>
                      <td className="nowrap">{first && <b>{roleText(t, d)}</b>}</td>
                      <td>{d.task}</td>
                      <td><b>{d.name}</b></td>
                      <td className="nowrap">{hoursText(d)}</td>
                      <td>{d.note}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        );
      })}
    </div>
  );
}
