// Bouts and results at HQ: each court's bouts in order with both sides as far as the results tell, a
// winner and how for each, poomsae scores, and the places as they are decided. On the day, how far each
// court has got and when it should finish, from the time now and the pace so far, and who has come to
// the waiting area for the next bouts.
import { useMemo, useState } from 'react';
import {
  boutKey, boutNo, categoryBouts, clock, courtQueues, dayTimetable, entryName, forecast, METHODS, PACE_MIN_SAMPLES, placings, stopMarked, toOrders, waitAlerts,
  type Action, type Bout, type CatBout, type DayTimetable, type Entry, type Forecast, type Method, type Publication, type Range, type StateReply,
} from '@court-flow/shared';
import type { Key, T } from '../src/i18n.ts';
import { ApiError, failText } from '../src/api.ts';
import { dayUnderWay, nowSec, rehearsal, useClock } from '../src/clock.ts';
import { clubText } from './Sheets.tsx';
import { roundText } from './TimeSheets.tsx';
import { METHOD_KEY } from '../src/names.ts';
import { WaitAlerts, WaitBoard, type WaitCtx } from '../src/Waiting.tsx';
import { useCaller } from '../src/Announce.tsx';

/** How many times the day is run for the time ranges. */
const RUNS = 100;
/** Same numbers each time, so the ranges do not jump about between updates. */
const seeded = () => { let x = 12345; return () => (x = (x * 16807) % 2147483647) / 2147483647; };
/** "11:10〜11:35", or nothing when the range is under two minutes. */
const span = (r: Range | undefined) => (r && r.lo >= 0 && r.hi - r.lo >= 120 ? `${clock(r.lo)}〜${clock(r.hi)}` : '');

type Row = { bout?: Bout; cb: CatBout; catId: string };

export function ResultsPage({ t, reply, act }: { t: T; reply: StateReply; act: (...a: Action[]) => Promise<void> }) {
  const s = reply.state;
  const [dayId, setDayId] = useState(s.days[0].id);
  const day = s.days.find(d => d.id === dayId) ?? s.days[0];
  const [court, setCourt] = useState<number | 'all'>('all');
  const [showDone, setShowDone] = useState(false);
  const [open, setOpen] = useState<string | null>(null);      // the bout (or score group) being entered
  const [note, setNote] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const es = useMemo(() => new Map(s.entries.map(e => [e.id, e])), [s.entries]);
  // Entries a doctor stop marked "withdraws from the next bout" (HQ only: the reason never leaves HQ).
  const marks = useMemo(() => stopMarked(s), [s]);
  const athletes = useMemo(() => new Map(s.athletes.map(a => [a.id, a])), [s.athletes]);
  const now = useClock();
  const live = dayUnderWay(s, day);
  const tt = useMemo(() => dayTimetable(s, day.id, live ? now : undefined), [s, day.id, live, now]);
  const set = s.settings;
  const queues = useMemo(() => (tt && live ? courtQueues(s, tt, Math.max(set.waitAhead, set.alertAhead) + 1) : null), [s, tt, live, set.waitAhead, set.alertAhead]);
  const [showWait, setShowWait] = useState(true);
  const caller = useCaller(t);
  const fc = useMemo(() => (tt && live ? forecast(tt.M, toOrders(tt.M, s.plans[day.id].courts), RUNS, seeded()) : null), [tt, live, s.plans, day.id]);
  const dayCats = useMemo(() => s.categories.filter(c => (c.dayId || s.days[0].id) === day.id), [s.categories, s.days, day.id]);
  // Every category's bouts with their sides, by "category|bout".
  const cbs = useMemo(() => {
    const m = new Map<string, CatBout>();
    for (const c of dayCats) for (const b of categoryBouts(s, c.id, tt?.M)?.bouts ?? []) m.set(`${c.id}|${b.key}`, b);
    return m;
  }, [s, tt, dayCats]);

  // With a court plan: each court's bouts in order. Without: each category's bouts.
  const groups: { title: string; rows: Row[] }[] = useMemo(() => {
    if (tt) {
      return tt.M.courts.map((_, c) => ({
        title: t('schCourt', { n: c + 1 }),
        rows: tt.bouts.filter(b => b.court === c).map(b => {
          const cb = cbs.get(`${b.catId}|${boutKey(tt.M.tasks[b.task])}`)!;
          return { bout: b, cb, catId: b.catId };
        }).filter(r => r.cb),
      }));
    }
    return dayCats.map(c => ({ title: c.name, rows: [...cbs.entries()].filter(([k]) => k.startsWith(`${c.id}|`)).map(([, cb]) => ({ cb, catId: c.id })) }));
  }, [tt, cbs, dayCats, t]);

  const name = (id: string | null) => {
    if (!id) return <span className="muted">{t('sideTbd')}</span>;
    const e = es.get(id);
    return e ? <><b>{entryName(e, athletes)}</b> <span className="small muted">{clubText(e, athletes)}</span></> : <span className="muted">?</span>;
  };
  // A side not known yet: whose winner (or loser) it will be.
  const pending = (b: Bout | undefined, i: number) => {
    const f = b?.feeds[i];
    const from = f && (f.k === 'win' || f.k === 'lose') && tt ? tt.byTask[f.task] : undefined;
    return <span className="muted">{from ? t(f!.k === 'win' ? 'sideWinner' : 'sideLoser', { no: boutNo(from) }) : t('sideTbd')}</span>;
  };
  const kyorugi = (id: string) => s.categories.find(c => c.id === id)?.event === 'K';
  const catName = (id: string) => s.categories.find(c => c.id === id)?.name ?? '?';
  const fail = (e: unknown) => {
    const d = e instanceof ApiError ? e.refusal?.detail?.[0] : undefined;
    setNote({ kind: 'err', text: d === 'laterBout' ? t('resLaterBout') : d === 'notLocked' ? t('resNotLocked') : failText(e, t) });
  };
  /** Sends one change; closes the open form unless `keep` (scores are entered one after another). */
  const send = async (a: Action, keep = false) => {
    try { await act(a); if (!keep) setOpen(null); setNote(null); } catch (e) { fail(e); }
  };

  const doneOf = (r: Row) => (r.cb.label.kind === 'score' ? scoreCount(r.catId) >= (r.cb.label.n) : !!r.cb.result);
  const scoreCount = (catId: string) => Object.keys(s.scores[catId] ?? {}).filter(id => s.assigned[id] === catId).length;
  const total = groups.reduce((a, g) => a + g.rows.length, 0);
  const done = groups.reduce((a, g) => a + g.rows.filter(doneOf).length, 0);

  return (
    <div className="entries">
      {s.days.length > 1 && (
        <div className="choice" role="tablist">
          {s.days.map((d, i) => (
            <button key={d.id} className={d.id === day.id ? 'on' : ''} onClick={() => { setDayId(d.id); setCourt('all'); setOpen(null); }}>
              {t('day', { n: i + 1 })}{d.date && ` ${d.date}`}
            </button>
          ))}
        </div>
      )}
      <div className="toolbar">
        {tt && (
          <div className="choice">
            <button className={court === 'all' ? 'on' : ''} onClick={() => setCourt('all')}>{t('allCourts')}</button>
            {tt.M.courts.map((_, c) => <button key={c} className={court === c ? 'on' : ''} onClick={() => setCourt(c)}>{c + 1}</button>)}
          </div>
        )}
        <label className="check"><input type="checkbox" checked={showDone} onChange={e => setShowDone(e.target.checked)} /> {t('resShowDone')}</label>
        <span className="spacer" />
        <span className="muted">{t('resProgress', { done, total })}</span>
      </div>
      {note && <div className={`msg ${note.kind}`} onClick={() => setNote(null)}>{note.text}</div>}
      {tt && queues && <WaitAlerts ctx={{ t, s, tt, es, athletes, now }} alerts={waitAlerts(queues, set.alertAhead, now)} onCall={it => caller.call({ t, s, tt, es, athletes, now }, it)} />}
      {caller.bar}
      {tt && live && fc && <Progress t={t} tt={tt} fc={fc} now={now} pub={s.published[day.id]} catName={id => s.categories.find(c => c.id === id)?.name ?? '?'} />}
      {tt && queues && (
        <section className="subcard">
          <div className="row">
            <b>{t('waitTitle')}</b>
            <span className="muted small">{t('waitUpTo', { n: set.waitAhead })}</span>
            <span className="spacer" />
            <button className="btn sm" onClick={() => setShowWait(!showWait)}>{showWait ? t('close') : t('waitShow')}</button>
          </div>
          {showWait && <WaitBoard ctx={{ t, s, tt, es, athletes, now } satisfies WaitCtx} queues={queues} upTo={set.waitAhead}
            onToggle={(it, id, here) => send({ t: 'arrived', categoryId: it.catId, bout: it.key, entryId: id, here, at: nowSec() }, true)}
            onCall={it => caller.call({ t, s, tt, es, athletes, now }, it)} />}
          {showWait && <p className="help">{t('waitTapHelp')}</p>}
        </section>
      )}
      <p className="help">{t(tt ? 'resHelp' : 'resHelpNoPlan')}</p>
      {!total && <p className="muted">{t('resNone')}</p>}

      <div className="resgroups">
        {groups.map((g, gi) => (court === 'all' || court === gi || !tt) && (
          <section key={gi} className="resgroup">
            <h3>{g.title} <span className="muted small">{t('resLeft', { n: g.rows.filter(r => !doneOf(r)).length })}</span></h3>
            {g.rows.filter(r => showDone || !doneOf(r)).map(r => {
              const id = `${r.catId}|${r.cb.key}`;
              const isOpen = open === id;
              const known = r.cb.sides.length === 2 && r.cb.sides.every(x => x !== null);
              const res = r.cb.result;
              const later = r.cb.next.some(k => cbs.get(`${r.catId}|${k}`)?.result);
              return (
                <div key={id} className={`resrow ${doneOf(r) ? 'done' : known || r.cb.label.kind === 'score' ? 'ready' : 'wait'}`}>
                  <div className="row">
                    {r.bout && <b className="bno">{boutNo(r.bout)}</b>}
                    {r.bout && (tt!.M.done[r.bout.task] >= 0
                      ? <span className="muted small">{t('resEnded', { t: clock(tt!.M.done[r.bout.task]) })}</span>
                      : <span className="small">{clock(r.bout.start)}{fc && span(fc.start[r.bout.task]) && <span className="muted"> ({span(fc.start[r.bout.task])})</span>}</span>)}
                    <span className="grow">{catName(r.catId)} · <span className="nowrap">{roundText(r.cb.label, t)}</span></span>
                    {res && (kyorugi(r.catId) ? <span className="tag">{t(METHOD_KEY[res.method])}{res.score && ` ${res.score}`}</span> : res.score && <span className="tag">{res.score}</span>)}
                  </div>
                  {r.cb.label.kind === 'score' ? (
                    <ScoreEntry t={t} catId={r.catId} reply={reply} es={es} athletes={athletes} open={isOpen}
                      onOpen={() => setOpen(isOpen ? null : id)} send={send} count={scoreCount(r.catId)} />
                  ) : (
                    <>
                      <div className="sides">
                        {r.cb.sides.map((x, i) => (
                          <div key={i} className={`rside ${i === 0 ? 'blue' : 'red'} ${res && res.winner === x ? 'win' : ''} ${res && res.winner !== x ? 'lose' : ''}`}>
                            <span className="corner">{t(i === 0 ? 'colBlue' : 'colRed')}</span> {x ? name(x) : pending(r.bout, i)}
                            {res?.winner === x && <span className="wmark">{t('resWin')}</span>}
                            {!res && x && marks.has(x) && <span className="tag bad">{t('mdStopMarkTag', { n: marks.get(x)! })}</span>}
                          </div>
                        ))}
                      </div>
                      {known && !isOpen && (
                        <div className="row">
                          <button className="btn sm" onClick={() => setOpen(id)}>{res ? t('resFix') : t('resEnter')}</button>
                          {!res && r.cb.sides.map(x => x && marks.has(x) && (
                            <button key={x} className="btn sm" onClick={() => send({ t: 'result', categoryId: r.catId, bout: r.cb.key, result: { winner: r.cb.sides.find(y => y !== x)!, method: 'wdr', at: nowSec() } })}>
                              {t('mdStopWdrHere')}：{entryName(es.get(x)!, athletes)}
                            </button>
                          ))}
                          {res && <button className="btn sm ghost" disabled={later} title={later ? t('resLaterBout') : undefined}
                            onClick={() => confirm(t('resRemoveConfirm')) && send({ t: 'resultRemoved', categoryId: r.catId, bout: r.cb.key })}>{t('resRemove')}</button>}
                        </div>
                      )}
                      {known && isOpen && (
                        <ResultForm t={t} kyorugi={kyorugi(r.catId)} sides={r.cb.sides as string[]} name={name}
                          init={res} lockWinner={!!res && later}
                          onCancel={() => setOpen(null)}
                          onSave={(winner, method, score) => send({ t: 'result', categoryId: r.catId, bout: r.cb.key, result: { winner, method, ...(score ? { score } : {}), at: res?.at ?? nowSec() } })} />
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </section>
        ))}
      </div>

      <Placings t={t} reply={reply} cats={dayCats.map(c => c.id)} es={es} athletes={athletes} />
    </div>
  );
}

function ResultForm({ t, kyorugi, sides, name, init, lockWinner, onSave, onCancel }: {
  t: T; kyorugi: boolean; sides: string[]; name: (id: string) => React.ReactNode; init?: { winner: string; method: Method; score?: string };
  lockWinner: boolean; onSave: (winner: string, method: Method, score: string) => void; onCancel: () => void;
}) {
  const [winner, setWinner] = useState<string | null>(init?.winner ?? null);
  const [method, setMethod] = useState<Method>(init?.method ?? 'pts');
  const [score, setScore] = useState(init?.score ?? '');
  return (
    <div className="resform">
      <div className="row">
        {sides.map((x, i) => (
          <button key={x} className={`btn winpick ${i === 0 ? 'blue' : 'red'} ${winner === x ? 'on' : ''}`} disabled={lockWinner && x !== init?.winner} onClick={() => setWinner(x)}>
            <span><span className="corner">{t(i === 0 ? 'colBlue' : 'colRed')}</span> {name(x)}</span>
          </button>
        ))}
      </div>
      <div className="row">
        {kyorugi && (
          <select className="field narrow" value={method} onChange={e => setMethod(e.target.value as Method)} aria-label={t('resMethod')}>
            {METHODS.map(m => <option key={m} value={m}>{t(METHOD_KEY[m])}</option>)}
          </select>
        )}
        <input className="field scorefield" value={score} maxLength={20} placeholder={t(kyorugi ? 'resScoreK' : 'resScoreP')} onChange={e => setScore(e.target.value)} aria-label={t('resScore')} />
        <button className="btn primary" disabled={!winner} onClick={() => winner && onSave(winner, method, score.trim())}>{t('resSave')}</button>
        <button className="btn ghost" onClick={onCancel}>{t('cancel')}</button>
      </div>
      {lockWinner && <p className="help">{t('resLaterBout')}</p>}
    </div>
  );
}

/** Poomsae ranked by score: one field per performer, in the drawn order. */
function ScoreEntry({ t, catId, reply, es, athletes, open, onOpen, send, count }: {
  t: T; catId: string; reply: StateReply; es: Map<string, Entry>; athletes: Map<string, import('@court-flow/shared').Athlete>;
  open: boolean; onOpen: () => void; send: (a: Action, keep?: boolean) => Promise<void>; count: number;
}) {
  const s = reply.state;
  const order = (s.draws[catId]?.slots ?? []).filter((x): x is string => !!x && s.assigned[x] === catId && !es.get(x)?.withdrawn);
  const sc = s.scores[catId] ?? {};
  const [draft, setDraft] = useState<Record<string, string>>({});
  const parse = (v: string) => { const x = v.trim().replace(',', '.'); return x === '' ? null : /^\d{1,3}(\.\d{1,3})?$/.test(x) && Number(x) <= 100 ? Number(x) : NaN; };
  const save = (id: string) => {
    const n = parse(draft[id] ?? '');
    if (Number.isNaN(n) || (n === null && !sc[id])) return;
    send({ t: 'score', categoryId: catId, entryId: id, score: n, at: sc[id]?.at ?? nowSec() }, true).then(() => setDraft(d => { const x = { ...d }; delete x[id]; return x; }));
  };
  return (
    <>
      <div className="row">
        <span className="muted small">{t('resScores', { n: count, m: order.length })}</span>
        <button className="btn sm" onClick={onOpen}>{open ? t('close') : t('resEnterScores')}</button>
      </div>
      {open && (
        <table className="ptable scoretable">
          <tbody>
            {order.map((id, i) => (
              <tr key={id}>
                <td className="n">{i + 1}</td>
                <td><b>{entryName(es.get(id)!, athletes)}</b> <span className="small muted">{clubText(es.get(id)!, athletes)}</span></td>
                <td className="score">
                  <input className={`field ${draft[id] !== undefined && Number.isNaN(parse(draft[id])) ? 'bad' : ''}`} inputMode="decimal" value={draft[id] ?? (sc[id] ? String(sc[id].score) : '')}
                    onChange={e => setDraft(d => ({ ...d, [id]: e.target.value }))} onBlur={() => draft[id] !== undefined && save(id)}
                    onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} aria-label={t('colScore')} title={t('resBadScore')} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

/** Places decided so far, category by category. */
function Placings({ t, reply, cats, es, athletes }: { t: T; reply: StateReply; cats: string[]; es: Map<string, Entry>; athletes: Map<string, import('@court-flow/shared').Athlete> }) {
  const s = reply.state;
  const rows = cats.map(id => ({ id, p: placings(s, id) })).filter(x => x.p.length);
  if (!rows.length) return null;
  return (
    <section className="subcard">
      <b>{t('resPlaces')}</b>
      <div className="placegrid">
        {rows.map(({ id, p }) => (
          <div key={id} className="placecard">
            <b>{s.categories.find(c => c.id === id)?.name}</b>
            {p.map(x => {
              const e = es.get(x.entryId);
              return <div key={x.entryId} className="small"><span className="place">{t('placeN', { n: x.place })}</span> {e ? entryName(e, athletes) : '?'} <span className="muted">{e ? clubText(e, athletes) : ''}</span></div>;
            })}
          </div>
        ))}
      </div>
    </section>
  );
}

/** How far each court has got: bouts left, what is next, when it should finish, and how late against the publication. */
function Progress({ t, tt, fc, now, pub, catName }: { t: T; tt: DayTimetable; fc: Forecast; now: number; pub?: Publication; catName: (id: string) => string }) {
  const { M, sch } = tt;
  const live = pub && !pub.off ? pub : null;
  const lateOn = (c: number) => {
    if (!live) return 0;
    let m = 0;
    M.divisions.forEach((dv, d) => {
      const p = live.times[dv.catId];
      if (sch.courtOf[d] !== c || !p || M.divTasks[d].every(i => M.done[i] >= 0)) return;
      const started = M.divTasks[d].some(i => M.done[i] >= 0);
      m = Math.max(m, started ? sch.divEnd[d] - p.end : sch.divStart[d] - p.start);
    });
    return m;
  };
  const pace = M.pace;
  const seen = [pace.nK >= PACE_MIN_SAMPLES && t('prgPaceK', { x: pace.K.toFixed(2) }), pace.nP >= PACE_MIN_SAMPLES && t('prgPaceP', { x: pace.P.toFixed(2) })].filter(Boolean);
  const paceText = seen.length ? t('prgPace', { txt: seen.join('・'), n: pace.nK + pace.nP }) : t('prgPaceNone');
  return (
    <section className="subcard progress">
      <div className="row">
        <b>{t('prgTitle')}</b>
        <span>{t('prgNow', { t: clock(now) })}{rehearsal && <span className="warn-text"> {t('prgRehearsal')}</span>}</span>
        <span className="spacer" />
        <span><b>{t('prgEnd', { t: clock(sch.end_) })}</b>{span(fc.end) && <span className="muted"> ({span(fc.end)})</span>}</span>
        {M.endTarget !== null && <span className={sch.end_ > M.endTarget ? 'warn-text' : 'muted'}>{t('prgTarget', { t: clock(M.endTarget) })}</span>}
      </div>
      <div className="prgcourts">
        {M.courts.map((_, c) => {
          const left = M.tasks.filter(x => sch.court[x.id] === c && M.done[x.id] < 0).map(x => x.id).sort((a, b) => sch.start[a] - sch.start[b]);
          const next = left.length ? tt.byTask[left[0]] : undefined;
          const late = lateOn(c);
          return (
            <div key={c} className={`prgcourt ${late >= 600 ? 'late' : ''}`}>
              <div className="row"><b>{t('schCourt', { n: c + 1 })}</b><span className="spacer" />{left.length ? t('prgLeft', { n: left.length }) : sch.court.includes(c) ? t('prgAllDone') : t('prgNoBouts')}</div>
              {next && <div className="small">{t('prgNext', { no: boutNo(next), t: clock(next.start) })} {catName(next.catId)}</div>}
              {left.length > 0 && <div className="small">{t('prgCourtEnd', { t: clock(sch.courtEnd[c]) })}{span(fc.courtEnd[c]) && <span className="muted"> ({span(fc.courtEnd[c])})</span>}</div>}
              {late >= 300 && <div className="small warn-text">{t('prgLate', { m: Math.round(late / 60) })}</div>}
            </div>
          );
        })}
      </div>
      <p className="help">{paceText} {t('prgHelp')}</p>
    </section>
  );
}
