import { useState, type ReactNode } from 'react';
import {
  blankCategory, boutSeconds, checkCategory, GRADES, RANK_MAX, rankLabel,
  type Action, type Category, type CategoryProblem, type CatSex, type EntryType, type EventKind, type State,
} from '@court-flow/shared';
import { ApiError, newId } from '../src/api.ts';
import { mss, type Key, type T } from '../src/i18n.ts';

const PROBLEM: Partial<Record<CategoryProblem, Key>> = {
  name: 'cName', nameTaken: 'cNameTaken', age: 'cAge', weight: 'cWeight', rank: 'cRank', bout: 'cBout',
};
const numOrNull = (s: string) => (s.trim() === '' ? null : Number(s.normalize('NFKC')));

/** One category: its name, who may enter, the format and the day. */
export function CategoryDialog({ t, state, category, event, hasEntries, act, onClose }: {
  t: T; state: State; category: Category | null; event: EventKind; hasEntries: boolean;
  act: (...a: Action[]) => Promise<void>; onClose: () => void;
}) {
  const [c, setC] = useState<Category>(category ?? blankCategory(newId(), event));
  // Numbers are edited as text, so a half-typed value does not jump around.
  const [txt, setTxt] = useState({
    ageMin: c.ageMin?.toString() ?? '', ageMax: c.ageMax?.toString() ?? '',
    weightOver: c.weightOver?.toString() ?? '', weightUpTo: c.weightUpTo?.toString() ?? '',
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Category>) => { setErr(''); setC(x => ({ ...x, ...patch })); };
  const bout = c.bout ?? state.settings.bout;

  const save = async () => {
    const next: Category = {
      ...c, name: c.name.trim(),
      ageMin: numOrNull(txt.ageMin), ageMax: numOrNull(txt.ageMax),
      weightOver: c.event === 'K' ? numOrNull(txt.weightOver) : null, weightUpTo: c.event === 'K' ? numOrNull(txt.weightUpTo) : null,
      type: c.event === 'K' ? 'single' : c.type,
      format: c.event === 'K' && c.format === 'score' ? 'bracket' : c.format,
      bout: c.event === 'K' ? c.bout : null,
    };
    const problems = checkCategory(next, state.categories, state.days);
    if (problems.length) { setErr(problems.map(p => t(PROBLEM[p] ?? 'cOther')).filter((v, i, a) => a.indexOf(v) === i).join(' ')); return; }
    // A draw belongs to its format: changing the format ends it.
    const draw = category ? state.draws[category.id] : undefined;
    if (draw && next.format !== draw.format && !confirm(t(draw.locked ? 'formatDropsLocked' : 'formatDropsDraw', { name: category!.name }))) return;
    setBusy(true);
    try { await act({ t: 'category', category: next }); onClose(); }
    catch (e) { setErr(e instanceof ApiError && e.reply.error === 'stale' ? t('stale') : t('saveFailed')); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (!category || !confirm(t('removeCategoryConfirm', { name: category.name }))) return;
    setBusy(true);
    try { await act({ t: 'categoryRemoved', id: category.id }); onClose(); } catch { setErr(t('saveFailed')); } finally { setBusy(false); }
  };

  // Updated from the latest value, so quick clicks in a row all count.
  const toggleGrade = (g: string) => { setErr(''); setC(x => ({ ...x, grades: x.grades.includes(g) ? x.grades.filter(v => v !== g) : GRADES.filter(v => v === g || x.grades.includes(v)) })); };
  const kindLocked = hasEntries;

  return (
    <div className="modal-back">
      <div className="modal wide" role="dialog" aria-label={t(category ? 'catEdit' : 'catNew')}>
        <h2>{t(category ? 'catEdit' : 'catNew')}</h2>
        <label className="lbl"><span>{t('catName')}</span>
          <input className="field" value={c.name} maxLength={120} autoFocus onChange={e => set({ name: e.target.value })} /></label>
        <div className="row">
          <Pick label={t('catEvent')}>
            <Seg value={c.event} disabled={kindLocked} onChange={v => set({ event: v, type: v === 'K' ? 'single' : c.type, format: v === 'K' && c.format === 'score' ? 'bracket' : c.format })}
              options={[['K', t('catK')], ['P', t('catP')]]} />
          </Pick>
          {c.event === 'P' && (
            <Pick label={t('catType')}>
              <Seg value={c.type} disabled={kindLocked} onChange={v => set({ type: v as EntryType })}
                options={[['single', t('single')], ['pair', t('pair')], ['team', t('team')]]} />
            </Pick>
          )}
          <Pick label={t('catSex')}>
            <Seg value={c.sex} onChange={v => set({ sex: v as CatSex })} options={[['M', t('sexM')], ['F', t('sexF')], ['X', t('sexX')]]} />
          </Pick>
        </div>
        {kindLocked && <p className="help">{t('catKindLocked')}</p>}
        <div className="grid">
          <label className="lbl"><span>{t('ageMin')}</span><input className="field" inputMode="numeric" value={txt.ageMin} onChange={e => setTxt({ ...txt, ageMin: e.target.value })} /></label>
          <label className="lbl"><span>{t('ageMax')}</span><input className="field" inputMode="numeric" value={txt.ageMax} onChange={e => setTxt({ ...txt, ageMax: e.target.value })} /></label>
          {c.event === 'K' && <>
            <label className="lbl"><span>{t('weightOverL')}</span><input className="field" inputMode="decimal" value={txt.weightOver} onChange={e => setTxt({ ...txt, weightOver: e.target.value })} /></label>
            <label className="lbl"><span>{t('weightUpToL')}</span><input className="field" inputMode="decimal" value={txt.weightUpTo} onChange={e => setTxt({ ...txt, weightUpTo: e.target.value })} /></label>
          </>}
          <label className="lbl"><span>{t('rankMin')}</span><RankSelect value={c.rankMin} t={t} onChange={v => set({ rankMin: v })} /></label>
          <label className="lbl"><span>{t('rankMax')}</span><RankSelect value={c.rankMax} t={t} onChange={v => set({ rankMax: v })} /></label>
        </div>
        <p className="help">{t('ageHelp')}{c.event === 'K' && ` ${t('weightHelp')}`}</p>
        <Pick label={t('grades')}>
          <div className="chips">
            {GRADES.map(g => <button key={g} type="button" className={`chipbtn${c.grades.includes(g) ? ' on' : ''}`} onClick={() => toggleGrade(g)}>{g}</button>)}
          </div>
          <span className="help">{t('gradesHelp')}</span>
        </Pick>
        <div className="row">
          <Pick label={t('format')}>
            <Seg value={c.format} onChange={v => set({ format: v })} options={formatOptions(c.event, t)} />
          </Pick>
          {state.days.length > 1 && (
            <label className="lbl"><span>{t('catDay')}</span>
              <select className="field" value={c.dayId || state.days[0].id} onChange={e => set({ dayId: e.target.value === state.days[0].id ? '' : e.target.value })}>
                {state.days.map((d, i) => <option key={d.id} value={d.id}>{t('day', { n: i + 1 })}{d.date && ` (${d.date})`}</option>)}
              </select>
            </label>
          )}
        </div>
        {c.event === 'K' && (
          <div className="subcard">
            <label className="check"><input type="checkbox" checked={c.bout !== null}
              onChange={e => set({ bout: e.target.checked ? { ...state.settings.bout } : null })} /> {t('ownBout')}</label>
            {c.bout && (
              <div className="row">
                <label className="lbl"><span>{t('rounds')}</span>
                  <select className="field" value={bout.rounds} onChange={e => set({ bout: { ...bout, rounds: +e.target.value } })}>
                    {[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
                <label className="lbl"><span>{t('roundSec')}</span>
                  <select className="field" value={bout.roundSec} onChange={e => set({ bout: { ...bout, roundSec: +e.target.value } })}>
                    {[...new Set([...Array.from({ length: 19 }, (_, i) => 30 + i * 15), bout.roundSec])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{mss(n)}</option>)}</select></label>
                <span className="estimate">{t('boutEstimate', { t: mss(boutSeconds(bout)) })}</span>
              </div>
            )}
          </div>
        )}
        {err && <div className="msg err">{err}</div>}
        <div className="row">
          {category && <button className="btn ghost" disabled={busy} onClick={remove}>{t('removeCategory')}</button>}
          <span className="spacer" />
          <button className="btn" onClick={onClose}>{t('cancel')}</button>
          <button className="btn primary" disabled={busy} onClick={save}>{t('save')}</button>
        </div>
      </div>
    </div>
  );
}

/** Kyorugi is a bracket or a round robin; poomsae may also be ranked by score (two poomsae each). */
export function formatOptions(event: EventKind, t: T): [Category['format'], string][] {
  const base: [Category['format'], string][] = [['bracket', t('bracket')], ['roundRobin', t('roundRobin')]];
  return event === 'P' ? [['score', t('scoreRank')], ...base] : base;
}

export function Pick({ label, children }: { label: string; children: ReactNode }) {
  return <div className="lbl"><span>{label}</span>{children}</div>;
}

export function Seg<V extends string>({ value, options, onChange, disabled }: { value: V; options: [V, string][]; onChange: (v: V) => void; disabled?: boolean }) {
  return (
    <div className="choice" role="radiogroup">
      {options.map(([v, label]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} disabled={disabled && value !== v}
          className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{label}</button>
      ))}
    </div>
  );
}

export function RankSelect({ value, onChange, t }: { value: number | null; onChange: (v: number | null) => void; t: T }) {
  return (
    <select className="field" value={value ?? ''} onChange={e => onChange(e.target.value === '' ? null : +e.target.value)}>
      <option value="">{t('noLimit')}</option>
      {Array.from({ length: RANK_MAX + 1 }, (_, i) => <option key={i} value={i}>{rankLabel(i)}</option>)}
    </select>
  );
}
