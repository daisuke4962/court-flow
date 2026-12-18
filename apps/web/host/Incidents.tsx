// HQ's record of accidents and injuries: written on the spot (or from a staff device's "injury" call),
// looked back on, printed and saved as CSV for the insurance claim or the association's report.
import { useEffect, useMemo, useState } from 'react';
import {
  blankDoctor, clock, DECISIONS, INCIDENT_NAME_MAX, INCIDENT_TEXT_MAX, STEPS, toCsv,
  type Action, type DoctorCheck, type HelpCall, type Incident, type State, type StateReply, type Step,
} from '@court-flow/shared';
import { failText, newId } from '../src/api.ts';
import { nowSec, runningDay } from '../src/clock.ts';
import type { Key, T } from '../src/i18n.ts';
import { fromText } from '../src/Messages.tsx';
import { fold } from '../src/Reception.tsx';
import { printPage } from '../src/print.ts';
import { download } from './exports.ts';
import { DECISION_KEY, DoctorSheet, StopDialog, useBoutChoices } from './Doctor.tsx';

const STEP_KEY: Record<Step, Key> = {
  firstAid: 'incFirstAid', medical: 'incMedical', ambulance: 'incAmbulance', family: 'incFamily', continued: 'incContinued', stopped: 'incStopped',
};

const hhmm = (sec: number) => clock(sec);
const secOf = (v: string) => (/^\d\d:\d\d$/.test(v) ? Number(v.slice(0, 2)) * 3600 + Number(v.slice(3)) * 60 : null);
const nowMinute = () => Math.floor(nowSec() / 60) * 60 % 86400;
const stepsText = (t: T, x: Incident) => x.steps.map(st => t(STEP_KEY[st])).join('・');

export const whereText = (t: T, x: Pick<Incident, 'where' | 'place'>) => (x.where === 'other' ? x.place || t('incOther') : fromText(t, x.where));
const clubOf = (s: State, x: Incident) => (x.athleteId ? s.athletes.find(a => a.id === x.athleteId)?.club ?? '' : '');
const dayText = (t: T, s: State, dayId: string) => {
  const i = s.days.findIndex(d => d.id === dayId);
  const d = s.days[i];
  return s.days.length > 1 || d?.date ? `${s.days.length > 1 ? t('day', { n: i + 1 }) : ''}${d?.date ? ` ${d.date}` : ''}`.trim() : '';
};

/** A new record, filled in from a staff device's call when there is one. */
export function newIncident(s: State, call?: HelpCall): Incident {
  const now = nowSec();
  return {
    id: newId(), dayId: runningDay(s).id, at: Math.floor((call?.at ?? now) / 60) * 60 % 86400, athleteId: '', name: '',
    where: call ? call.from : 'c1', place: '', what: call?.text ?? '', steps: [], note: '', by: '', ...(call ? { callId: call.id } : {}),
  };
}

export function IncidentDialog({ t, s, start, act, onClose, onSaved }: {
  t: T; s: State; start: Incident; act: (...a: Action[]) => Promise<void>; onClose: () => void;
  /** After saving (the page opens the doctor-stop list from here). */
  onSaved?: (x: Incident) => void;
}) {
  const [x, setX] = useState<Incident>(start);
  const [time, setTime] = useState(hhmm(start.at));
  const [exam, setExam] = useState(start.doctor && start.doctor.examAt >= 0 ? hhmm(start.doctor.examAt) : '');
  const [decided, setDecided] = useState(start.doctor && start.doctor.decidedAt >= 0 ? hhmm(start.doctor.decidedAt) : '');
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<Incident>) => setX({ ...x, ...p });
  const doc = x.doctor;
  const setDoc = (p: Partial<DoctorCheck>) => doc && set({ doctor: { ...doc, ...p } });
  const day = s.days.find(d => d.id === x.dayId) ?? s.days[0];
  const found = useMemo(() => {
    const f = fold(q);
    return f ? s.athletes.filter(a => [a.name, a.kana].some(v => fold(v).includes(f))).slice(0, 8) : [];
  }, [q, s.athletes]);
  const athlete = x.athleteId ? s.athletes.find(a => a.id === x.athleteId) : undefined;
  const at = secOf(time);
  const examAt = secOf(exam) ?? -1, decidedAt = secOf(decided) ?? -1;
  const order = !doc || examAt < 0 || decidedAt < 0 || decidedAt >= examAt;
  const choices = useBoutChoices(t, s, x.athleteId, x.dayId, at);
  const ready = at !== null && !!x.name.trim() && !!x.what.trim() && (x.where !== 'other' || !!x.place.trim()) && order;
  const save = async () => {
    if (!ready || busy) return;
    setBusy(true);
    const out: Incident = { ...x, at: at!, ...(doc ? { doctor: { ...doc, examAt, decidedAt } } : {}) };
    try { await act({ t: 'incident', incident: out }); onClose(); onSaved?.(out); } catch (e) { setErr(failText(e, t)); } finally { setBusy(false); }
  };
  const boutValue = (b: { catId: string; key: string }) => `${b.catId}|${b.key}`;
  const wheres = [...Array.from({ length: day.courts }, (_, i) => `c${i + 1}`), 'waiting', 'reception', 'awards', 'other'];

  return (
    <div className="modal-back" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal wide incform" role="dialog" aria-label={t('incTitle')}>
        <h2>{t('incTitle')}</h2>
        <div className="row">
          {s.days.length > 1 && (
            <select className="field narrow" value={x.dayId} onChange={e => set({ dayId: e.target.value })} aria-label={t('incDay')}>
              {s.days.map((d, i) => <option key={d.id} value={d.id}>{t('day', { n: i + 1 })}{d.date && ` ${d.date}`}</option>)}
            </select>
          )}
          <label className="inl">{t('incAt')} <input className="field narrow" type="time" value={time} onChange={e => setTime(e.target.value)} /></label>
        </div>

        <div>
          <b>{t('incWho')}</b>
          {athlete ? (
            <div className="row">
              <span className="grow">{athlete.name}<span className="muted small"> {athlete.club}</span></span>
              <button className="btn sm ghost" onClick={() => set({ athleteId: '', name: '', bout: undefined })}>{t('incChange')}</button>
            </div>
          ) : (
            <>
              <input className="field" value={q || x.name} maxLength={INCIDENT_NAME_MAX} placeholder={t('incWhoPlaceholder')}
                onChange={e => { setQ(e.target.value); set({ name: e.target.value }); }} aria-label={t('incWho')} />
              {found.length > 0 && (
                <div className="incfound">
                  {found.map(a => <button key={a.id} className="btn sm" onClick={() => { set({ athleteId: a.id, name: a.name }); setQ(''); }}>{a.name}<span className="muted small"> {a.club}</span></button>)}
                </div>
              )}
              <p className="small muted">{t('incWhoHelp')}</p>
            </>
          )}
        </div>

        {x.athleteId && (choices.length > 0 || x.bout) && (
          <label className="stack"><b>{t('incBout')}</b>
            <select className="field" value={x.bout ? boutValue(x.bout) : ''} onChange={e => set({ bout: choices.find(b => boutValue(b) === e.target.value) })}>
              <option value="">{t('incBoutNone')}</option>
              {x.bout && !choices.some(b => boutValue(b) === boutValue(x.bout!)) && <option value={boutValue(x.bout)}>{x.bout.text}</option>}
              {choices.map(b => <option key={boutValue(b)} value={boutValue(b)}>{b.text}</option>)}
            </select>
            <span className="small muted">{t('incBoutHelp')}</span>
          </label>
        )}

        <div>
          <b>{t('incWhere')}</b>
          <div className="incchips">
            {wheres.map(w => <button key={w} className={`btn sm${x.where === w ? ' primary' : ''}`} onClick={() => set({ where: w })}>{w === 'other' ? t('incOther') : fromText(t, w)}</button>)}
          </div>
          {x.where === 'other' && <input className="field" value={x.place} maxLength={INCIDENT_NAME_MAX} placeholder={t('incPlacePlaceholder')} onChange={e => set({ place: e.target.value })} aria-label={t('incWhere')} />}
        </div>

        <label className="stack"><b>{t('incWhat')}</b>
          <textarea className="field" rows={2} value={x.what} maxLength={INCIDENT_TEXT_MAX} placeholder={t('incWhatPlaceholder')} onChange={e => set({ what: e.target.value })} />
        </label>

        <div>
          <b>{t('incSteps')}</b>
          <div className="incchips">
            {STEPS.map(st => (
              <label key={st} className="check"><input type="checkbox" checked={x.steps.includes(st)}
                onChange={e => set({ steps: e.target.checked ? [...x.steps, st] : x.steps.filter(y => y !== st) })} /> {t(STEP_KEY[st])}</label>
            ))}
          </div>
        </div>

        <div className="mdbox">
          <label className="check"><input type="checkbox" checked={!!doc} onChange={e => set({ doctor: e.target.checked ? blankDoctor() : undefined })} /> <b>{t('mdSaw')}</b></label>
          {doc && (
            <>
              <div className="choice" role="radiogroup" aria-label={t('mdDecision')}>
                {DECISIONS.map(dc => (
                  <button key={dc} role="radio" aria-checked={doc.decision === dc} className={`${doc.decision === dc ? 'on' : ''}${dc === 'stop' ? ' stopchoice' : ''}`} onClick={() => setDoc({ decision: dc })}>{t(DECISION_KEY[dc])}</button>
                ))}
              </div>
              <label className="check"><input type="checkbox" checked={doc.referred} onChange={e => setDoc({ referred: e.target.checked })} /> {t('mdReferred')}</label>
              <label className="inl">{t('mdName')} <input className="field" value={doc.name} maxLength={INCIDENT_NAME_MAX} onChange={e => setDoc({ name: e.target.value })} /></label>
              <div className="row">
                <label className="inl">{t('mdExamAt')} <input className="field narrow" type="time" value={exam} onChange={e => setExam(e.target.value)} /></label>
                <button className="btn sm ghost" onClick={() => setExam(hhmm(nowMinute()))}>{t('mdNow')}</button>
                <label className="inl">{t('mdDecidedAt')} <input className="field narrow" type="time" value={decided} onChange={e => setDecided(e.target.value)} /></label>
                <button className="btn sm ghost" onClick={() => setDecided(hhmm(nowMinute()))}>{t('mdNow')}</button>
              </div>
              {!order && <div className="msg err">{t('mdTimeOrder')}</div>}
              <label className="stack">{t('mdFindings')}
                <textarea className="field" rows={2} value={doc.findings} maxLength={INCIDENT_TEXT_MAX} placeholder={t('mdFindingsPlaceholder')} onChange={e => setDoc({ findings: e.target.value })} />
              </label>
              <label className="check"><input type="checkbox" checked={doc.sheetBack} onChange={e => setDoc({ sheetBack: e.target.checked })} /> {t('mdSheetBack')}</label>
              <p className="small muted">{t('mdResponsibility')}</p>
            </>
          )}
        </div>

        <label className="stack"><b>{t('incNote')}</b>
          <textarea className="field" rows={2} value={x.note} maxLength={INCIDENT_TEXT_MAX} placeholder={t('incNotePlaceholder')} onChange={e => set({ note: e.target.value })} />
        </label>
        <label className="inl">{t('incBy')} <input className="field narrow" value={x.by} maxLength={INCIDENT_NAME_MAX} onChange={e => set({ by: e.target.value })} /></label>

        {err && <div className="msg err">{err}</div>}
        <div className="row end">
          <button className="btn" onClick={onClose}>{t('cancel')}</button>
          <button className="btn primary" disabled={!ready || busy} onClick={save}>{t('save')}</button>
        </div>
      </div>
    </div>
  );
}

function incidentsCsv(t: T, s: State, xs: Incident[]): string {
  const time = (v: number | undefined) => (v !== undefined && v >= 0 ? hhmm(v) : '');
  return toCsv([
    ['No.', t('incDay'), t('incAt'), t('incWho'), t('colClub'), t('incWhere'), t('incBout'), t('incWhat'), t('incSteps'), t('incNote'), t('incBy'),
      t('mdDecision'), t('mdReferred'), t('mdName'), t('mdExamAt'), t('mdDecidedAt'), t('mdFindings'), t('mdSheetBack')],
    ...xs.map(x => {
      const d = x.doctor;
      return [x.no ? String(x.no) : '', dayText(t, s, x.dayId), hhmm(x.at), x.name, clubOf(s, x), whereText(t, x), x.bout?.text ?? '', x.what, stepsText(t, x), x.note, x.by,
        d ? t(DECISION_KEY[d.decision]) : '', d?.referred ? '○' : '', d?.name ?? '', time(d?.examAt), time(d?.decidedAt), d?.findings ?? '', d ? (d.sheetBack ? '○' : '×') : ''];
    }),
  ]);
}

/** What goes to the printer: the list (default), or medical record sheets (null = a blank one). */
type Printing = { sheets: (Incident | null)[]; copies: 1 | 2 };

export function IncidentsPage({ t, reply, act }: { t: T; reply: StateReply; act: (...a: Action[]) => Promise<void> }) {
  const s = reply.state;
  const [open, setOpen] = useState<Incident | null>(null);
  const [stopId, setStopId] = useState<string | null>(null);
  const [ask, setAsk] = useState<Incident[] | null>(null);
  const [printing, setPrinting] = useState<Printing | null>(null);
  const [saved, setSaved] = useState('');
  const [err, setErr] = useState('');
  const order = (a: Incident, b: Incident) => s.days.findIndex(d => d.id === a.dayId) - s.days.findIndex(d => d.id === b.dayId) || a.at - b.at;
  const xs = [...s.incidents].sort(order);
  const remove = async (x: Incident) => {
    if (!confirm(t('incRemoveConfirm', { name: x.name }))) return;
    try { await act({ t: 'incidentRemoved', id: x.id }); } catch (e) { setErr(failText(e, t)); }
  };
  const multi = s.days.length > 1;
  const title = `${s.settings.name || t('untitled')}_${t('navIncidents')}`;
  // The sheets are in the page once this renders; then they go to the printer and the list comes back.
  useEffect(() => {
    if (!printing) return;
    void printPage(printing.sheets.length === 1 && printing.sheets[0] ? `${title}_${t('mdSheetTitle')}_${printing.sheets[0].no ?? ''}` : `${title}_${t('mdSheetTitle')}`)
      .finally(() => setPrinting(null));
  }, [printing]); // eslint-disable-line react-hooks/exhaustive-deps
  const checked = xs.filter(x => x.doctor && x.doctor.decision !== 'pending');
  const out = xs.filter(x => x.doctor && !x.doctor.sheetBack).length;
  const exportCsv = () => { if (confirm(t('mdCsvPrivate'))) setSaved(download(incidentsCsv(t, s, xs), t('navIncidents'), s, t)); };

  return (
    <div className="incidents">
      <div className="noprint">
        <p className="help">{t('incHelp')}</p>
        <div className="row">
          <button className="btn primary" onClick={() => setOpen(newIncident(s))}>＋ {t('incAdd')}</button>
          <span className="spacer" />
          <button className="btn sm" onClick={() => setPrinting({ sheets: [null], copies: 1 })}>{t('mdPrintBlank')}</button>
          <button className="btn sm" onClick={() => (checked.length ? setAsk(checked) : alert(t('mdPrintAllNone')))}>{t('mdPrintAll')}</button>
          <button className="btn sm" disabled={!xs.length} onClick={exportCsv}>{t('exportCsv')}</button>
          <button className="btn sm" disabled={!xs.length} onClick={() => printPage(title)}>{t('doPrint')}</button>
        </div>
        {out > 0 && <div className="msg info">{t('mdSheetsOut', { n: out })}</div>}
        {saved && <p className="ok-text small">{t('savedAs', { f: saved })}</p>}
        {err && <div className="msg err">{err}</div>}
        {!xs.length ? <p className="muted">{t('incNone')}</p> : (
          <div className="inclist">
            {xs.map(x => (
              <div key={x.id} className="inccard">
                <div className="row">
                  {x.no && <span className="muted small">{t('mdNo', { n: x.no })}</span>}
                  <b>{multi && `${t('day', { n: s.days.findIndex(d => d.id === x.dayId) + 1 })} `}{hhmm(x.at)}</b>
                  <b>{x.name}</b><span className="muted small">{clubOf(s, x)}</span>
                  <span className="tag">{whereText(t, x)}</span>
                  <span className="spacer" />
                  {x.doctor?.decision === 'stop' && <button className="btn sm" onClick={() => setStopId(x.id)}>{t('mdStopOpen')}</button>}
                  {x.doctor && <button className="btn sm" onClick={() => setAsk([x])}>{t('mdPrintSheet')}</button>}
                  <button className="btn sm ghost" onClick={() => setOpen(x)}>{t('edit')}</button>
                  <button className="btn sm ghost" onClick={() => void remove(x)}>{t('incRemove')}</button>
                </div>
                {x.bout && <div className="small">{x.bout.text}</div>}
                <div>{x.what}</div>
                {x.doctor && (
                  <div className="incchips">
                    <span className={`tag${x.doctor.decision === 'stop' ? ' bad' : x.doctor.decision === 'continue' ? ' ok' : ''}`}>{t('mdDecision')}：{t(DECISION_KEY[x.doctor.decision])}</span>
                    {x.doctor.referred && <span className="tag">{t('mdReferredTag')}</span>}
                    {x.doctor.name && <span className="small">{x.doctor.name}{x.doctor.decidedAt >= 0 && ` ${hhmm(x.doctor.decidedAt)}`}</span>}
                    {!x.doctor.sheetBack && <span className="tag warn">{t('mdSheetNotBack')}</span>}
                  </div>
                )}
                {x.steps.length > 0 && <div className="incchips">{x.steps.map(st => <span key={st} className={`tag${st === 'ambulance' ? ' bad' : ''}`}>{t(STEP_KEY[st])}</span>)}</div>}
                {x.note && <div className="small">{x.note}</div>}
                {x.by && <div className="small muted">{t('incByText', { name: x.by })}</div>}
              </div>
            ))}
          </div>
        )}
        <p className="small muted">{t('incPrivate')}</p>
      </div>

      {printing ? (
        <div className="mdprint">
          {printing.sheets.flatMap((x, i) => (printing.copies === 2 ? (['hq', 'doctor'] as const) : [undefined]).map(c => (
            <DoctorSheet key={`${i}-${c ?? ''}`} t={t} s={s} x={x} copy={c} whereText={y => whereText(t, y)} steps={y => stepsText(t, y)} />
          )))}
        </div>
      ) : (
      <section className="sheet flow incprint">
        <header className="sheethead">
          <div className="tourn"><span>{s.settings.name || t('untitled')}</span><span>{s.settings.venue}</span></div>
          <h1>{t('navIncidents')}</h1>
          <div className="meta">{t('incCount', { n: xs.length })}</div>
        </header>
        <table className="ptable">
          <thead><tr><th>{t('incAt')}</th><th>{t('incWho')}</th><th>{t('incWhere')}</th><th>{t('incWhat')}</th><th>{t('incSteps')}</th><th>{t('incNote')}</th></tr></thead>
          <tbody>
            {xs.map(x => (
              <tr key={x.id}>
                <td className="nowrap">{dayText(t, s, x.dayId) && <div className="small">{dayText(t, s, x.dayId)}</div>}{hhmm(x.at)}</td>
                <td><b>{x.name}</b><div className="small">{clubOf(s, x)}</div></td>
                <td className="nowrap">{whereText(t, x)}</td>
                <td>{x.what}</td>
                <td>{stepsText(t, x)}{x.doctor && <div className="small">{t('mdDecision')}：{t(DECISION_KEY[x.doctor.decision])}</div>}</td>
                <td>{x.note}{x.by && <div className="small">{t('incByText', { name: x.by })}</div>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      )}

      {open && <IncidentDialog t={t} s={s} start={open} act={act} onClose={() => setOpen(null)} onSaved={x => x.doctor?.decision === 'stop' && setStopId(x.id)} />}
      {stopId && <StopDialog t={t} s={s} id={stopId} act={act} onClose={() => setStopId(null)} />}
      {ask && (
        <div className="modal-back" onClick={e => { if (e.target === e.currentTarget) setAsk(null); }}>
          <div className="modal" role="dialog" aria-label={t('mdPrintSheet')}>
            <h2>{t('mdPrintSheet')}{ask.length > 1 && <span className="muted small"> {t('incCount', { n: ask.length })}</span>}</h2>
            <div className="row">
              <button className="btn" onClick={() => { setPrinting({ sheets: ask, copies: 1 }); setAsk(null); }}>{t('mdCopies1')}</button>
              <button className="btn" onClick={() => { setPrinting({ sheets: ask, copies: 2 }); setAsk(null); }}>{t('mdCopies2')}</button>
            </div>
            <div className="row end"><button className="btn ghost" onClick={() => setAsk(null)}>{t('cancel')}</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
