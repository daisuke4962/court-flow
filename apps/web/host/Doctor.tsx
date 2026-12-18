// A doctor's check on an injury: the choices of bout for the record, the list HQ goes through after a
// doctor stop, and the medical record sheet the doctor fills in and signs (the signed paper is the original).
import { useMemo, useState } from 'react';
import {
  athleteBouts, boutKey, boutNo, clock, dayTimetable, entryName, stopPlan,
  type Action, type Decision, type DoctorCheck, type Incident, type IncidentBout, type Method, type State, type StopItem,
} from '@court-flow/shared';
import { failText } from '../src/api.ts';
import { nowSec } from '../src/clock.ts';
import type { Key, T } from '../src/i18n.ts';
import { roundText } from '../src/names.ts';

export const DECISION_KEY: Record<Decision, Key> = { pending: 'mdPending', continue: 'mdContinue', stop: 'mdStop' };

/** "<court-no> " for a bout with a number in its day's timetable, by "category|bout". */
function numbers(s: State): (catId: string, key: string) => { no: string; start: number } | null {
  const memo = new Map<string, Map<string, { no: string; start: number }>>();
  return (catId, key) => {
    const c = s.categories.find(x => x.id === catId);
    const dayId = c?.dayId || s.days[0]?.id;
    if (!dayId) return null;
    if (!memo.has(dayId)) {
      const m = new Map<string, { no: string; start: number }>();
      const tt = dayTimetable(s, dayId);
      for (const b of tt?.bouts ?? []) m.set(`${b.catId}|${boutKey(tt!.M.tasks[b.task])}`, { no: boutNo(b), start: b.start });
      memo.set(dayId, m);
    }
    return memo.get(dayId)!.get(`${catId}|${key}`) ?? null;
  };
}

const catName = (s: State, id: string) => s.categories.find(c => c.id === id)?.name ?? '?';

/** The athlete's bouts and performances as choices for the record: that day's first, nearest to `at`. */
export function useBoutChoices(t: T, s: State, athleteId: string, dayId: string, at: number | null): IncidentBout[] {
  return useMemo(() => {
    if (!athleteId) return [];
    const num = numbers(s);
    const xs = athleteBouts(s, athleteId).map(x => {
      const n = num(x.catId, x.bout.key);
      return { catId: x.catId, key: x.bout.key, text: `${n ? `${n.no} ` : ''}${catName(s, x.catId)} · ${roundText(x.bout.label, t)}`, day: x.dayId === dayId ? 0 : 1, start: n?.start ?? -1 };
    });
    const far = (x: { start: number }) => (x.start < 0 || at === null ? 1e9 : Math.abs(x.start - at));
    return xs.sort((a, b) => a.day - b.day || far(a) - far(b)).map(({ catId, key, text }) => ({ catId, key, text }));
  }, [t, s, athleteId, dayId, at]);
}

/** The list after a doctor stop: each item applied by HQ with the actions it already has. */
export function StopDialog({ t, s, id, act, onClose }: {
  t: T; s: State; id: string; act: (...a: Action[]) => Promise<void>; onClose: () => void;
}) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState<Method>('rsc');
  const x = s.incidents.find(y => y.id === id);
  const plan = useMemo(() => (x ? stopPlan(s, x) : []), [s, x]);
  const num = useMemo(() => numbers(s), [s]);
  if (!x) return null;
  const athletes = new Map(s.athletes.map(a => [a.id, a]));
  const name = (entryId: string) => { const e = s.entries.find(y => y.id === entryId); return e ? entryName(e, athletes) : '?'; };
  const cat = (catId: string) => (catId ? catName(s, catId) : t('mdNotAssigned'));
  const run = async (...a: Action[]) => {
    if (busy) return;
    setBusy(true);
    try { await act(...a); setErr(''); } catch (e) { setErr(failText(e, t)); } finally { setBusy(false); }
  };
  const doc: DoctorCheck | undefined = x.doctor;
  const mark = (entryId: string, on: boolean) => doc && run({ t: 'incident', incident: { ...x, doctor: { ...doc, stopMarks: on ? [...doc.stopMarks, entryId] : doc.stopMarks.filter(y => y !== entryId) } } });
  const wdr = (catId: string, key: string, winner: string) => run({ t: 'result', categoryId: catId, bout: key, result: { winner, method: 'wdr', at: nowSec() } });
  const done = <span className="tag ok">{t('mdStopDone')}</span>;

  const item = (it: StopItem, i: number) => {
    if (it.k === 'bout') {
      const n = num(it.catId, it.key);
      return (
        <div key={i} className="stopitem">
          <div className="row"><b>{t('mdStopBout')}</b><span className="grow">{n && <b>{n.no} </b>}{cat(it.catId)} · {name(it.entryId)}</span>{it.done && done}</div>
          {!it.done && (it.opponent ? (
            <div className="row">
              <select className="field narrow" value={method} onChange={e => setMethod(e.target.value as Method)} aria-label={t('resMethod')}>
                <option value="rsc">{t('methRsc')}</option>
                <option value="wdr">{t('methWdr')}</option>
              </select>
              <button className="btn primary sm" disabled={busy}
                onClick={() => run({ t: 'result', categoryId: it.catId, bout: it.key, result: { winner: it.opponent!, method, at: nowSec() } })}>
                {t('mdStopOppWin')}：{name(it.opponent)}
              </button>
            </div>
          ) : <p className="small muted">{t('mdStopOppTbd')}</p>)}
        </div>
      );
    }
    if (it.k === 'withdraw') {
      return (
        <div key={i} className="stopitem">
          <div className="row">
            <span className="grow"><b>{name(it.entryId)}</b> <span className="muted small">{cat(it.catId)}</span></span>
            {it.done ? <>{done}<button className="btn sm ghost" disabled={busy} onClick={() => run({ t: 'withdrawn', entryId: it.entryId, withdrawn: false })}>{t('mdStopUndo')}</button></>
              : <button className="btn sm" disabled={busy} onClick={() => confirm(t('mdStopConfirmWithdraw', { name: name(it.entryId), cat: cat(it.catId) })) && run({ t: 'withdrawn', entryId: it.entryId, withdrawn: true })}>{t('mdStopWithdraw')}</button>}
          </div>
          {it.team && <p className="small muted">{t('mdStopTeam')}</p>}
        </div>
      );
    }
    return (
      <div key={i} className="stopitem">
        <div className="row">
          <span className="grow"><b>{name(it.entryId)}</b> <span className="muted small">{cat(it.catId)}</span></span>
          {it.marked && done}
          <button className="btn sm" disabled={busy || !doc} onClick={() => mark(it.entryId, !it.marked)}>{t(it.marked ? 'mdStopUnmark' : 'mdStopMark')}</button>
        </div>
        <p className="small muted">{t('mdStopNext')}</p>
        {it.team && <p className="small muted">{t('mdStopTeam')}</p>}
        {it.ready.map(r => (
          <div key={r.key} className="row">
            <button className="btn sm" disabled={busy} onClick={() => wdr(it.catId, r.key, r.opponent)}>{(n => (n ? t('mdStopWdr', { no: n.no }) : t('mdStopWdrHere')))(num(it.catId, r.key))}</button>
            <span className="small">{name(r.opponent)}</span>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="modal-back" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal wide" role="dialog" aria-label={t('mdStopTitle')}>
        <h2>{t('mdStopTitle')}</h2>
        <p><b>{x.name}</b>{x.no && <span className="muted small"> {t('mdNo', { n: x.no })}</span>}</p>
        <p className="help">{t('mdStopHelp')}</p>
        {!x.athleteId ? <p className="muted">{t('mdStopNoAthlete')}</p>
          : !plan.length ? <p className="muted">{t('mdStopNone')}</p>
          : <div className="stoplist">{plan.map(item)}</div>}
        {err && <div className="msg err">{err}</div>}
        <div className="row end"><button className="btn" onClick={onClose}>{t('close')}</button></div>
      </div>
    </div>
  );
}

const box = (on: boolean) => (on ? '■' : '□');
const timeOr = (sec: number) => (sec >= 0 ? clock(sec) : '　　：　　');

/** One medical record sheet (A4). `x` null: a blank one, filled in by hand. */
export function DoctorSheet({ t, s, x, copy, whereText, steps }: {
  t: T; s: State; x: Incident | null; copy?: 'hq' | 'doctor';
  whereText: (x: Incident) => string; steps: (x: Incident) => string;
}) {
  const di = x ? s.days.findIndex(d => d.id === x.dayId) : -1;
  const date = di >= 0 ? s.days[di].date : '';
  const club = x?.athleteId ? s.athletes.find(a => a.id === x.athleteId)?.club ?? '' : '';
  const d = x?.doctor;
  const row = (label: string, value: React.ReactNode, cls = '') => <tr className={cls}><th>{label}</th><td>{value}</td></tr>;
  return (
    <section className="sheet mdsheet">
      <header className="sheethead">
        <div className="tourn"><span>{s.settings.name || t('untitled')}</span><span>{s.settings.venue}</span></div>
        <h1>{t('mdSheetTitle')}{x?.no && <small>{t('mdNo', { n: x.no })}</small>}</h1>
        {copy && <div className="mdcopy">{t(copy === 'hq' ? 'mdCopyHq' : 'mdCopyDoctor')}</div>}
      </header>
      <h3>{t('mdSecAthlete')}</h3>
      <table className="mdtable"><tbody>
        {row(t('mdLblName'), x?.name ?? '')}
        {row(t('mdLblClub'), club)}
        {row(t('mdLblBout'), x?.bout?.text ?? '')}
        {row(t('mdLblWhere'), x ? whereText(x) : '')}
      </tbody></table>
      <h3>{t('mdSecHappened')}</h3>
      <table className="mdtable"><tbody>
        {row(t('mdLblWhen'), x ? `${date ? `${date} ` : ''}${clock(x.at)}` : '')}
        {row(t('incWhat'), x?.what ?? '', 'tall')}
        {row(t('incSteps'), x ? steps(x) : '')}
      </tbody></table>
      <h3>{t('mdSecExam')}</h3>
      <table className="mdtable"><tbody>
        {row(t('mdExamAt'), timeOr(d?.examAt ?? -1))}
        {row(t('mdDecidedAt'), timeOr(d?.decidedAt ?? -1))}
        {row(t('mdFindings').replace(/（.*）|\(.*\)/, ''), d?.findings ?? '', 'findings')}
      </tbody></table>
      <h3>{t('mdSecDecision')}</h3>
      <div className="mdchecks">
        <span>{box(d?.decision === 'continue')} {t('mdContinue')}</span>
        <span>{box(d?.decision === 'stop')} {t('mdStop')}</span>
      </div>
      <div className="mdchecks">
        <span>{box(!!d?.referred)} {t('mdReferred')}</span>
        <span className="mdline">{t('mdHospital')}：</span>
      </div>
      <h3>{t('mdSecDoctor')}</h3>
      <table className="mdtable sign"><tbody>
        {row(t('mdSignName'), d?.name ?? '')}
        {row(t('mdSignature'), '')}
      </tbody></table>
      <h3>{t('mdSecHq')}</h3>
      <table className="mdtable sign"><tbody>
        {row(t('mdSignName'), '')}
        {row(t('mdSignature'), '')}
        {row(t('mdTime'), '')}
      </tbody></table>
      <h3>{t('mdSecTold')}</h3>
      <div className="mdchecks">
        <span>□ {t('mdTold')}</span>
        <span className="mdline">{t('mdToldWho')}：</span>
      </div>
      <p className="mdfoot">{t('mdFoot')}</p>
    </section>
  );
}
