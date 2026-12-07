import { useEffect, useMemo, useRef, useState } from 'react';
import {
  boutNo, boutNumbers, buildModel, clock, decode, drift, finalOf, keptNumbers, numberBouts, publicationDiffers, publishTimes, quickPlan, secondsClash, toIds, toOrders,
  type Action, type CourtKind, type Model, type Plan, type Schedule, type StateReply,
} from '@court-flow/shared';
import type { Key, T } from '../src/i18n.ts';
import type { PlanReply, PlanRequest } from '../src/planner.worker.ts';
import { dayUnderWay, useClock } from '../src/clock.ts';

const KIND: Record<CourtKind, Key> = { K: 'schKindK', P: 'schKindP', KP: 'schKindKP' };
const BUDGETS = [5, 15, 30];
const pad = (n: number) => String(n).padStart(2, '0');
/** Local date and time, "2026-12-03 18:20". */
const stamp = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function SchedulePage({ t, reply, act }: { t: T; reply: StateReply; act: (...a: Action[]) => Promise<void> }) {
  const s = reply.state;
  const [dayId, setDayId] = useState(s.days[0].id);
  const day = s.days.find(d => d.id === dayId) ?? s.days[0];
  const [note, setNote] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [budget, setBudget] = useState(15);
  const [running, setRunning] = useState<{ until: number } | null>(null);
  const [, tick] = useState(0);
  const worker = useRef<Worker | null>(null);
  // On the day, a new plan is shown as a proposal first.
  const [proposal, setProposal] = useState<PlanReply | null>(null);
  const clockNow = useClock();
  const underWay = dayUnderWay(s, day);

  const M = useMemo(() => buildModel(s, day.id, underWay ? { now: clockNow } : undefined), [s, day.id, underWay, clockNow]);
  const plan: Plan | undefined = s.plans[day.id];
  const orders = useMemo(() => (plan ? toOrders(M, plan.courts) : null), [M, plan]);
  const sch = useMemo(() => (orders ? decode(M, orders) : null), [M, orders]);
  const name = (id: string) => s.categories.find(c => c.id === id)?.name ?? '?';
  const placed = new Set(orders?.flat() ?? []);
  const unplaced = M.divisions.map((_, i) => i).filter(i => !placed.has(i));

  useEffect(() => () => worker.current?.terminate(), []);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => tick(x => x + 1), 500);
    return () => clearInterval(id);
  }, [running]);

  const save = async (courts: string[][], how: Plan['how'] = 'hand') => {
    try { await act({ t: 'plan', dayId: day.id, plan: { courts, how } }); return true; }
    catch { setNote({ kind: 'err', text: t('saveFailed') }); return false; }
  };
  const edit = (f: (o: number[][]) => void) => {
    const o = (orders ?? M.courts.map(() => [])).map(x => [...x]);
    f(o);
    return save(toIds(M, o));
  };

  const runAuto = () => {
    worker.current?.terminate();
    const w = new Worker(new URL('../src/planner.worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    const budgetMs = budget * 1000;
    setRunning({ until: Date.now() + budgetMs });
    setNote(null);
    setProposal(null);
    // A hard stop, in case the planner ever overruns its time.
    const guard = setTimeout(() => { w.terminate(); setRunning(null); setNote({ kind: 'err', text: t('schAutoFailed') }); }, budgetMs + 15000);
    w.onmessage = async (ev: MessageEvent<PlanReply>) => {
      clearTimeout(guard); w.terminate(); worker.current = null; setRunning(null);
      const r = ev.data;
      if (plan && !r.improved) { setNote({ kind: 'ok', text: t('schAutoNoBetter') }); return; }
      if (plan && underWay) { setProposal(r); return; }
      if (await save(r.courts, 'auto')) setNote({ kind: 'ok', text: t('schAutoDone', { end: clock(r.end), n: r.evals.toLocaleString() }) });
    };
    w.onerror = () => { clearTimeout(guard); w.terminate(); setRunning(null); setNote({ kind: 'err', text: t('schAutoFailed') }); };
    w.postMessage({ state: s, dayId: day.id, budgetMs, seed: Math.floor(Math.random() * 2 ** 31), ...(underWay ? { now: clockNow } : {}) } satisfies PlanRequest);
  };
  const cancel = () => { worker.current?.terminate(); worker.current = null; setRunning(null); };

  const target = M.endTarget;
  const end = sch?.end_ ?? null;
  const estimated = M.divisions.filter(d => d.estimated).length;
  // Each court's categories in the order they start (the order of events can put a later one first).
  const shown = useMemo(() => (orders && sch ? orders.map(l => [...l].sort((a, b) =>
    (sch.divStart[a] < 0 ? Infinity : sch.divStart[a]) - (sch.divStart[b] < 0 ? Infinity : sch.divStart[b]))) : []), [orders, sch]);
  // The published timetable, and how far the plan has moved from it.
  const pub = s.published[day.id];
  const live = pub && !pub.off ? pub : null;
  const now = useMemo(() => (sch ? publishTimes(M, sch) : null), [M, sch]);
  const dr = live && sch ? drift(M, sch) : null;
  const differs = !!live && !!now && publicationDiffers(now, live.times);
  const nos = useMemo(() => (sch ? numberBouts(M, sch, keptNumbers(s, day.id)).byTask : []), [M, sch, s, day.id]);
  const gone = live ? Object.keys(live.times).filter(id => !M.index.has(id) || !now?.[id]) : [];
  const added = live && now ? Object.keys(now).filter(id => !live.times[id]).length : 0;
  const publish = () => {
    if (!now || !Object.keys(now).length) return;
    const v = (pub?.version ?? 0) + 1;
    if (!confirm(t('pubConfirm', { v }) + (unplaced.length ? `\n\n${t('pubConfirmUnplaced', { n: unplaced.length })}` : ''))) return;
    act({ t: 'publish', dayId: day.id, at: stamp(), times: now, nos: boutNumbers(M, nos) })
      .then(() => setNote({ kind: 'ok', text: t('pubDone', { v }) }), () => setNote({ kind: 'err', text: t('saveFailed') }));
  };
  const finalsOf = (d: number) => M.divTasks[d].filter(i => M.detach[i] && sch && sch.court[i] >= 0);

  return (
    <div className="entries">
      {s.days.length > 1 && (
        <div className="choice" role="tablist">
          {s.days.map((d, i) => (
            <button key={d.id} className={d.id === day.id ? 'on' : ''} onClick={() => { setDayId(d.id); setNote(null); setProposal(null); }}>
              {t('day', { n: i + 1 })}{d.date && ` ${d.date}`}
            </button>
          ))}
        </div>
      )}
      <div className="toolbar">
        {running ? <>
          <span className="busy">{t('schAutoRunning', { n: Math.max(0, Math.ceil((running.until - Date.now()) / 1000)) })}</span>
          <button className="btn" onClick={cancel}>{t('schCancel')}</button>
        </> : <>
          <button className="btn primary" disabled={!M.divisions.length} onClick={runAuto}>{t('schAuto')}</button>
          <select className="field narrow" value={budget} onChange={e => setBudget(+e.target.value)} aria-label={t('schBudget')}>
            {BUDGETS.map(b => <option key={b} value={b}>{t('schSec', { n: b })}</option>)}
          </select>
          <button className="btn" disabled={!M.divisions.length} onClick={() => save(toIds(M, quickPlan(M)), 'auto')}>{t('schQuick')}</button>
          <span className="spacer" />
          {plan && <button className="btn ghost" onClick={() => confirm(t('schClearConfirm')) && act({ t: 'planRemoved', dayId: day.id })}>{t('schClear')}</button>}
        </>}
      </div>
      {note && <div className={`msg ${note.kind}`} onClick={() => setNote(null)}>{note.text}</div>}
      {proposal && sch && orders && <Proposal t={t} M={M} sch={sch} p={proposal} name={name}
        onUse={() => { const c = proposal.courts; setProposal(null); save(c, 'auto').then(ok => ok && setNote({ kind: 'ok', text: t('propUsed') })); }}
        onDrop={() => setProposal(null)} />}

      <div className="summary">
        {t('schStart', { t: clock(M.start) })}
        {end !== null && <> · {t('schEnd', { t: clock(end) })}</>}
        {end !== null && target !== null && (end > target
          ? <span className="warn-text"> · {t('schOver', { t: clock(target), m: Math.ceil((end - target) / 60) })}</span>
          : <span className="muted"> · {t('schWithin', { t: clock(target), m: Math.floor((target - end) / 60) })}</span>)}
        {plan && <span className="muted small"> · {t(plan.how === 'auto' ? 'schHowAuto' : 'schHowHand')}</span>}
      </div>
      {plan && sch && (
        <div className={`subcard pubbox ${live && differs ? 'warnbox' : ''}`}>
          <div className="row">
            <span className="grow">
              {!pub ? t('pubNone')
                : pub.off ? t('pubOff', { v: pub.version })
                : <><b>{t('pubLive', { v: pub.version, at: pub.at })}</b>{' '}
                  {differs && dr && (dr.changed > 0 || gone.length > 0 || added > 0)
                    ? <span className="warn-text">{dr.changed > 0 && t('pubChanged', { n: dr.changed })}{dr.maxLate >= 60 && ` ${t('pubMaxLate', { m: Math.round(dr.maxLate / 60) })}`}{added > 0 && ` ${t('pubAdded', { n: added })}`}</span>
                    : differs ? <span className="muted">{t('pubEndsOnly')}</span>
                    : <span className="muted">{t('pubSame')}</span>}</>}
            </span>
            {(!live || differs) && <button className="btn primary" onClick={publish}>{t(live || pub ? 'pubAgain' : 'pubNow', { v: (pub?.version ?? 0) + 1 })}</button>}
            {live && <button className="btn ghost" onClick={() => confirm(t('pubOffConfirm', { v: live.version })) && act({ t: 'unpublish', dayId: day.id })}>{t('pubWithdraw')}</button>}
          </div>
          {gone.length > 0 && <div className="small warn-text">{t('pubGone', { names: gone.map(name).join('、') })}</div>}
        </div>
      )}
      <p className="help">
        {underWay && `${t('schUnderWay', { t: clock(clockNow) })} `}
        {live && `${t('pubNotBefore')} `}
        {t('schHelp', { cap: M.cap })}
        {M.lunch && ` ${t('schLunch', { s: clock(M.lunch[0]), e: clock(M.lunch[1]) })}`}
        {M.finalsFrom !== null && ` ${t('schFinalsNote', { c: M.finalsCourt + 1, t: clock(M.finalsFrom) })}`}
        {estimated > 0 && ` ${t('schEstimatedNote', { n: estimated })}`}
      </p>

      {plan && sch && M.seconds && <SecondsBox t={t} M={M} sch={sch} />}
      {!M.divisions.length && <p className="muted">{t('schNoCats')}</p>}
      {M.divisions.length > 0 && !plan && <p className="muted">{t('schNoPlan')}</p>}
      {sch && sch.stuck.length > 0 && <p className="warn-text small">{t('schStuck', { names: sch.stuck.map(d => name(M.divisions[d].catId)).join('、') })}</p>}

      {plan && orders && sch && (
        <div className="courts" style={{ gridTemplateColumns: `repeat(${M.courts.length}, minmax(200px, 1fr))` }}>
          {M.courts.map((kind, c) => (
            <section key={c} className="court">
              <header>
                <b>{t('schCourt', { n: c + 1 })}</b> <span className="muted small">{t(KIND[kind])}</span>
                <div className="small">{sch.court.includes(c) ? t('schCourtEnd', { t: clock(sch.courtEnd[c]) }) : t('schEmpty')}</div>
              </header>
              {shown[c].map((d, i) => {
                const dv = M.divisions[d];
                // ↑ and ↓ swap with the card shown next to it, unless the order of events already decides which goes first.
                const canSwap = (e: number | undefined) => e !== undefined && (M.order === 'parallel' || M.divisions[e].kind === dv.kind);
                const swap = (e: number) => edit(o => { const a = o[c].indexOf(d), b = o[c].indexOf(e); [o[c][a], o[c][b]] = [o[c][b], o[c][a]]; });
                const fin = finalsOf(d);
                const own = M.divTasks[d].filter(x => !fin.includes(x));
                const fought = M.divTasks[d].filter(x => M.done[x] >= 0).length;
                const others = M.eligible[d].filter(x => x !== c);
                return (
                  <div key={dv.catId} className={`slotcard ${dv.kind === 'P' ? 'pk' : ''}`}>
                    <div className="row nowrap">
                      <b className="grow">{name(dv.catId)}</b>
                      <span className="muted small">{dv.n}</span>
                    </div>
                    <div className="small">
                      {sch.divStart[d] < 0 ? t('schNotRun')
                        : own.length ? t('schSpan', { s: clock(Math.min(...own.map(x => sch.start[x]))), e: clock(Math.max(...own.map(x => sch.end[x]))) })
                        : t('schFinalOnly')}
                      <span className="muted"> · {t('schBouts', { n: M.divTasks[d].length })}</span>
                      {own.length > 0 && nos[own[0]] && (() => {
                        const ns = own.map(x => nos[x]!).filter(Boolean).sort((a, b) => a.no - b.no);
                        return <span className="muted"> · {ns.length > 1 ? t('schNos', { a: boutNo(ns[0]), b: boutNo(ns[ns.length - 1]) }) : boutNo(ns[0])}</span>;
                      })()}
                      {dv.estimated && <span className="tag st-none">{t('schEstimated')}</span>}
                      {fought > 0 && <span className={`tag ${fought === M.divTasks[d].length ? 'off' : ''}`}>{fought === M.divTasks[d].length ? t('schAllFought') : t('schFought', { n: fought, m: M.divTasks[d].length })}</span>}
                    </div>
                    {live && (() => {
                      const p = live.times[dv.catId];
                      if (!p) return <div className="small"><span className="tag">{t('pubNew')}</span></div>;
                      const late = sch.divStart[d] - p.start;
                      const f = finalOf(M, d);
                      const fLate = p.final && f >= 0 && sch.start[f] >= 0 ? sch.start[f] - p.final.start : 0;
                      return <>
                        {(p.court !== c || late >= 60) && <div className="small warn-text">{t('pubWas', { c: p.court + 1, t: clock(p.start) })}{late >= 60 && ` · ${t('pubLater', { m: Math.round(late / 60) })}`}</div>}
                        {p.final && fLate >= 60 && <div className="small warn-text">{t('pubWasFinal', { t: clock(p.final.start) })} · {t('pubLater', { m: Math.round(fLate / 60) })}</div>}
                      </>;
                    })()}
                    {fin.length > 0 && <div className="small muted">{t('schFinal', { t: clock(Math.min(...fin.map(x => sch.start[x]))), c: M.finalsCourt + 1 })}{nos[fin[0]] && ` · ${boutNo(nos[fin[0]]!)}`}</div>}
                    <div className="row cardbtns">
                      <button className="btn sm" title={t('moveUp')} disabled={!canSwap(shown[c][i - 1])} onClick={() => swap(shown[c][i - 1])}>↑</button>
                      <button className="btn sm" title={t('moveDown')} disabled={!canSwap(shown[c][i + 1])} onClick={() => swap(shown[c][i + 1])}>↓</button>
                      {others.length > 0 && <select className="field narrow" value="" onChange={e => {
                        const to = +e.target.value;
                        if (e.target.value !== '') edit(o => { o[c].splice(o[c].indexOf(d), 1); o[to].push(d); });
                      }}>
                        <option value="">{t('schMoveTo')}</option>
                        {others.map(x => <option key={x} value={x}>{t('schCourt', { n: x + 1 })}</option>)}
                      </select>}
                      {fought === 0 && <button className="btn sm ghost" onClick={() => edit(o => { o[c].splice(o[c].indexOf(d), 1); })}>{t('schTakeOff')}</button>}
                    </div>
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      )}

      {plan && unplaced.length > 0 && (
        <div className="subcard warnbox">
          <b>{t('schUnplaced')}</b>
          {unplaced.map(d => (
            <div key={d} className="row">
              <span className="grow">{name(M.divisions[d].catId)} <span className="muted small">{M.divisions[d].n}</span></span>
              <select className="field narrow" value="" onChange={e => { const to = +e.target.value; if (e.target.value !== '') edit(o => { o[to].push(d); }); }}>
                <option value="">{t('schPut')}</option>
                {M.eligible[d].map(x => <option key={x} value={x}>{t('schCourt', { n: x + 1 })}</option>)}
              </select>
            </div>
          ))}
        </div>
      )}
      {M.idle.length > 0 && <p className="muted small">{t('schIdle', { names: M.idle.map(name).join('、') })}</p>}
    </div>
  );
}

/** A new plan for a day under way, shown before it is used: what moves, and when the day ends. */
function Proposal({ t, M, sch, p, name, onUse, onDrop }: {
  t: T; M: Model; sch: Schedule; p: PlanReply; name: (id: string) => string; onUse: () => void; onDrop: () => void;
}) {
  const next = useMemo(() => decode(M, toOrders(M, p.courts)), [M, p]);
  const rows = M.divisions.map((dv, d) => ({ dv, d })).filter(({ d }) =>
    !M.divTasks[d].every(i => M.done[i] >= 0) && next.divStart[d] >= 0
    && (next.courtOf[d] !== sch.courtOf[d] || Math.abs(next.divStart[d] - sch.divStart[d]) >= 300))
    .sort((a, b) => next.divStart[a.d] - next.divStart[b.d]);
  const where = (x: Schedule, d: number) => `${t('schCourt', { n: x.courtOf[d] + 1 })} ${clock(x.divStart[d])}`;
  return (
    <div className="subcard proposal">
      <div className="row">
        <b className="grow">{t('propTitle')}</b>
        <span>{t('propEnd', { a: clock(sch.end_), b: clock(next.end_) })}</span>
      </div>
      {rows.length ? (
        <table className="ptable">
          <tbody>
            {rows.map(({ dv, d }) => (
              <tr key={dv.catId} className={next.courtOf[d] !== sch.courtOf[d] ? 'moved' : ''}>
                <td><b>{name(dv.catId)}</b></td>
                <td className="nowrap">{where(sch, d)}</td>
                <td>→</td>
                <td className="nowrap"><b>{where(next, d)}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted small">{t('propOrderOnly')}</p>}
      <div className="row">
        <button className="btn primary" onClick={onUse}>{t('propUse')}</button>
        <button className="btn ghost" onClick={onDrop}>{t('propDrop')}</button>
        <span className="help">{t('propHelp')}</span>
      </div>
    </div>
  );
}

/** Where a club may be short of seconds: the sure clashes, then those that depend on who wins. */
const MAYBE = 0.2, SHOW = 30;
function SecondsBox({ t, M, sch }: { t: T; M: Model; sch: Schedule }) {
  const [open, setOpen] = useState(false);
  const { sure, maybe } = useMemo(() => {
    const all = secondsClash(M, sch, true).clashes;
    return {
      sure: all.filter(x => x.p >= 0.99).sort((a, b) => a.from - b.from || a.club.localeCompare(b.club, 'ja')),
      maybe: all.filter(x => x.p < 0.99 && x.p >= MAYBE),
    };
  }, [M, sch]);
  const row = (x: (typeof sure)[number], p?: boolean) => (
    <li key={`${x.club}|${x.from}|${x.courts.join()}`}>
      <b>{x.club}</b> {clock(x.from)}〜{clock(x.to)} <span className="muted">{x.courts.map(c => t('schCourt', { n: c + 1 })).join('・')}</span>
      {p && <span className="muted"> {t('secClashP', { p: Math.round(x.p * 100) })}</span>}
    </li>
  );
  return (
    <div className={`subcard ${sure.length ? 'warnbox' : ''}`}>
      <div className="row">
        <b className="grow">{t('secClashTitle')}</b>
        {maybe.length > 0 && <button className="btn sm" onClick={() => setOpen(!open)}>{t(open ? 'secClashHide' : 'secClashShow')}</button>}
      </div>
      <p className="help">{t('secClashHelp')}</p>
      {!sure.length && <p className="small">{t('secClashNoSure')}</p>}
      {sure.length > 0 && <>
        <p className="small warn-text">{t('secClashSure', { n: sure.length })}</p>
        <ul className="small seclist">{sure.slice(0, SHOW).map(x => row(x))}</ul>
        {sure.length > SHOW && <p className="small muted">{t('secClashMore', { n: sure.length - SHOW })}</p>}
      </>}
      <p className="small muted">{t('secClashMaybe', { n: maybe.length, p: MAYBE * 100 })}</p>
      {open && <>
        <ul className="small seclist">{maybe.slice(0, SHOW).map(x => row(x, true))}</ul>
        {maybe.length > SHOW && <p className="small muted">{t('secClashMore', { n: maybe.length - SHOW })}</p>}
      </>}
    </div>
  );
}
