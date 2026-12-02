import { useMemo, useState } from 'react';
import {
  checkCategory, GRADES, makeSeries, readWeights, WT_TABLES,
  type Action, type CatSex, type Format, type EntryType, type EventKind, type State,
} from '@court-flow/shared';
import { newId } from '../src/api.ts';
import type { Key, T } from '../src/i18n.ts';
import { formatOptions, Pick, RankSelect, Seg } from './CategoryDialog.tsx';

type Tpl = 'custom' | 'cadet' | 'junior' | 'senior';
const TPL_KEY: Record<Tpl, Key> = { custom: 'tplCustom', cadet: 'tplCadet', junior: 'tplJunior', senior: 'tplSenior' };
const numOrNull = (s: string) => (s.trim() === '' ? null : Number(s.normalize('NFKC')));

/** Makes a family of categories at once: one per sex and weight band, from a WT table or the organiser's own limits. */
export function SeriesDialog({ t, state, act, onClose }: {
  t: T; state: State; act: (...a: Action[]) => Promise<void>; onClose: () => void;
}) {
  const firstEvent: EventKind = state.settings.events === 'P' ? 'P' : 'K';
  const [tpl, setTpl] = useState<Tpl>('custom');
  const [event, setEvent] = useState<EventKind>(firstEvent);
  const [type, setType] = useState<EntryType>('single');
  const [sexes, setSexes] = useState<CatSex[]>(['M', 'F']);
  const [prefix, setPrefix] = useState('');
  const [ageMin, setAgeMin] = useState('');
  const [ageMax, setAgeMax] = useState('');
  const [grades, setGrades] = useState<string[]>([]);
  const [rankMin, setRankMin] = useState<number | null>(null);
  const [rankMax, setRankMax] = useState<number | null>(null);
  const [weights, setWeights] = useState<Record<'M' | 'F' | 'X', string>>({ M: '', F: '', X: '' });
  const [format, setFormat] = useState<Format>(firstEvent === 'P' ? 'score' : 'bracket');
  const [dayId, setDayId] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const words = { M: t('seriesM'), F: t('seriesF'), X: '' };
  const sexWord = (x: CatSex) => (x === 'M' ? t('sexM') : x === 'F' ? t('sexF') : t('sexX'));

  const applyTemplate = (v: Tpl) => {
    setTpl(v);
    setErr('');
    if (v === 'custom') return;
    const w = WT_TABLES.find(x => x.id === v)!;
    setEvent('K'); setType('single'); setFormat('bracket');
    setSexes(['M', 'F']);
    setAgeMin(String(w.ageMin)); setAgeMax(w.ageMax === null ? '' : String(w.ageMax));
    setWeights({ M: w.M.join(', '), F: w.F.join(', '), X: '' });
    setPrefix(t(TPL_KEY[v]).replace(/[（(].*$/, '').replace(/^WT\s*/, '').trim());
  };

  // What would be made, and which of those already exist.
  const plan = useMemo(() => {
    const read: Partial<Record<CatSex, number[]>> = {};
    let bad = false;
    for (const x of sexes) {
      const w = event === 'K' ? readWeights(weights[x]) : [];
      if (w === null) bad = true; else read[x] = w;
    }
    if (bad) return { bad: true, make: [], skip: new Set<string>(), problem: '' };
    const base = {
      event, type: event === 'K' ? 'single' as const : type, ageMin: numOrNull(ageMin), ageMax: numOrNull(ageMax), grades,
      rankMin, rankMax, prefix: prefix.trim(), format: event === 'K' && format === 'score' ? 'bracket' as const : format, dayId,
    };
    const made = sexes.flatMap(x => makeSeries({ ...base, sexes: [x], weights: read[x] ?? [] }, newId, words));
    const skip = new Set<string>();
    let problem = '';
    const kept = [...state.categories];
    for (const c of made) {
      const ps = checkCategory(c, kept, state.days);
      if (ps.includes('nameTaken')) { skip.add(c.id); continue; }
      if (ps.length && !problem) problem = ps.includes('name') ? t('cName') : ps.includes('age') ? t('cAge') : ps.includes('rank') ? t('cRank') : t('cOther');
      kept.push(c);
    }
    return { bad: false, make: made, skip, problem };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event, type, sexes, prefix, ageMin, ageMax, grades, rankMin, rankMax, weights, format, dayId, state.categories, state.days, t]);

  const toMake = plan.make.filter(c => !plan.skip.has(c.id));

  const create = async () => {
    if (plan.bad) { setErr(t('weightsBad')); return; }
    if (plan.problem) { setErr(plan.problem); return; }
    if (!toMake.length) return;
    setBusy(true);
    try { await act({ t: 'categoriesAdded', categories: toMake }); onClose(); }
    catch { setErr(t('saveFailed')); }
    finally { setBusy(false); }
  };

  const toggleSex = (x: CatSex) => {
    setErr('');
    // Mixed stands alone: a mixed category beside boys and girls of the same band would overlap.
    if (x === 'X') { setSexes(cur => (cur.includes('X') ? ['M', 'F'] : ['X'])); return; }
    setSexes(cur => {
      const next: CatSex[] = cur.filter(v => v !== 'X');
      return next.includes(x) ? next.filter(v => v !== x) : (['M', 'F'] as CatSex[]).filter(v => v === x || next.includes(v));
    });
  };
  const toggleGrade = (g: string) => setGrades(gs => (gs.includes(g) ? gs.filter(x => x !== g) : GRADES.filter(x => x === g || gs.includes(x))));

  return (
    <div className="modal-back">
      <div className="modal wide" role="dialog" aria-label={t('seriesTitle')}>
        <h2>{t('seriesTitle')}</h2>
        <div className="row">
          <label className="lbl"><span>{t('template')}</span>
            <select className="field" value={tpl} onChange={e => applyTemplate(e.target.value as Tpl)}>
              {(Object.keys(TPL_KEY) as Tpl[]).filter(v => v === 'custom' || state.settings.events !== 'P').map(v => <option key={v} value={v}>{t(TPL_KEY[v])}</option>)}
            </select>
          </label>
        </div>
        {tpl !== 'custom' && <p className="help">{t('tplNote')}{state.settings.ageBase !== 'yearEnd' && <><br /><span className="warn-text">{t('tplAgeNote')}</span></>}</p>}
        <div className="row">
          <Pick label={t('catEvent')}>
            <Seg value={event} onChange={v => { setEvent(v); setErr(''); setFormat(v === 'P' ? 'score' : 'bracket'); }} options={[['K', t('catK')], ['P', t('catP')]]} />
          </Pick>
          {event === 'P' && (
            <Pick label={t('catType')}>
              <Seg value={type} onChange={v => setType(v as EntryType)} options={[['single', t('single')], ['pair', t('pair')], ['team', t('team')]]} />
            </Pick>
          )}
          <Pick label={t('sexes')}>
            <div className="row">
              {(['M', 'F', 'X'] as CatSex[]).map(x => (
                <label key={x} className="check"><input type="checkbox" checked={sexes.includes(x)} onChange={() => toggleSex(x)} /> {sexWord(x)}</label>
              ))}
            </div>
          </Pick>
        </div>
        <label className="lbl"><span>{t('prefix')}</span>
          <input className="field" value={prefix} maxLength={80} onChange={e => setPrefix(e.target.value)} /></label>
        <p className="help">{t('prefixHelp')}</p>
        <div className="grid">
          <label className="lbl"><span>{t('ageMin')}</span><input className="field" inputMode="numeric" value={ageMin} onChange={e => setAgeMin(e.target.value)} /></label>
          <label className="lbl"><span>{t('ageMax')}</span><input className="field" inputMode="numeric" value={ageMax} onChange={e => setAgeMax(e.target.value)} /></label>
          <label className="lbl"><span>{t('rankMin')}</span><RankSelect value={rankMin} t={t} onChange={setRankMin} /></label>
          <label className="lbl"><span>{t('rankMax')}</span><RankSelect value={rankMax} t={t} onChange={setRankMax} /></label>
        </div>
        <Pick label={t('grades')}>
          <div className="chips">
            {GRADES.map(g => <button key={g} type="button" className={`chipbtn${grades.includes(g) ? ' on' : ''}`} onClick={() => toggleGrade(g)}>{g}</button>)}
          </div>
          <span className="help">{t('gradesHelp')}</span>
        </Pick>
        {event === 'K' && sexes.map(x => (
          <label key={x} className="lbl"><span>{t('weightsFor', { sex: sexWord(x) })}</span>
            <input className="field" value={weights[x]} placeholder="25, 30, 35" onChange={e => { setErr(''); setWeights({ ...weights, [x]: e.target.value }); }} /></label>
        ))}
        {event === 'K' && <p className="help">{t('weightsHelp')}</p>}
        <div className="row">
          <Pick label={t('format')}>
            <Seg value={format} onChange={setFormat} options={formatOptions(event, t)} />
          </Pick>
          {state.days.length > 1 && (
            <label className="lbl"><span>{t('catDay')}</span>
              <select className="field" value={dayId || state.days[0].id} onChange={e => setDayId(e.target.value === state.days[0].id ? '' : e.target.value)}>
                {state.days.map((d, i) => <option key={d.id} value={d.id}>{t('day', { n: i + 1 })}{d.date && ` (${d.date})`}</option>)}
              </select>
            </label>
          )}
        </div>
        <div className="subcard">
          {plan.bad ? <span className="warn-text">{t('weightsBad')}</span> : <>
            <b>{t('willCreate', { n: toMake.length })}</b>
            <ul className="preview">
              {plan.make.map(c => (
                <li key={c.id} className={plan.skip.has(c.id) ? 'off' : ''}>
                  {c.name || '—'}{plan.skip.has(c.id) && <span className="muted small"> — {t('exists')}</span>}
                </li>
              ))}
            </ul>
          </>}
        </div>
        {err && <div className="msg err">{err}</div>}
        <div className="row end">
          <button className="btn" onClick={onClose}>{t('cancel')}</button>
          <button className="btn primary" disabled={busy || plan.bad || !toMake.length} onClick={create}>{t('create')}</button>
        </div>
      </div>
    </div>
  );
}
