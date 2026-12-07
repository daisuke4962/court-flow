// The page on staff devices (a tablet or phone at a court, or at the waiting area), opened from the QR
// code at HQ. A court's page: the bout on now, big, with who has come, its result in a few taps when
// results are entered on court, the next bouts, and the last results to undo a slip. The waiting area's:
// every court's bouts up to the call, tap a name as they come. Reception's: everyone competing that day,
// tap who has come, and their weight where the tournament weighs.
import { useMemo, useState } from 'react';
import {
  boutKey, boutNo, clock, courtQueues, dayTimetable, entryName, METHODS,
  type Action, type Athlete, type Day, type Entry, type Method, type State, type WaitItem,
} from '@court-flow/shared';
import { ApiError, failText, useStaffTournament } from '../src/api.ts';
import { dayUnderWay, nowSec, runningDay, useClock } from '../src/clock.ts';
import { LANG_NAMES, useLang, type Lang, type T } from '../src/i18n.ts';
import { METHOD_KEY } from '../src/names.ts';
import { ItemHead, WaitBoard, Who, type WaitCtx } from '../src/Waiting.tsx';
import { useCaller } from '../src/Announce.tsx';
import { ReceptionBoard } from '../src/Reception.tsx';
import { AwardsBoard } from '../src/Awards.tsx';
import { NoticeBanner, StaffHelp } from '../src/Messages.tsx';

type Role = { court: number } | 'waiting' | 'reception' | 'awards';

const params = new URLSearchParams(location.search);
const KEY = params.get('k') ?? '';
const roleFromUrl = (): Role | null => {
  if (params.get('view') === 'waiting') return 'waiting';
  if (params.get('view') === 'reception') return 'reception';
  if (params.get('view') === 'awards') return 'awards';
  const c = Number(params.get('court'));
  return Number.isInteger(c) && c >= 1 && c <= 20 ? { court: c - 1 } : null;
};
/** The reception desk this device works at (0: all of reception). */
const deskFromUrl = () => { const n = Number(params.get('desk')); return Number.isInteger(n) && n >= 1 && n <= 10 ? n : 0; };
/** Keeps the role in the address, so a reload (or a bookmark) opens the same page. */
const saveRole = (r: Role | null, desk = 0) => {
  const q = new URLSearchParams(location.search);
  q.delete('court');
  q.delete('view');
  q.delete('desk');
  if (r === 'reception' && desk) q.set('desk', String(desk));
  if (r === 'waiting' || r === 'reception' || r === 'awards') q.set('view', r);
  else if (r) q.set('court', String(r.court + 1));
  history.replaceState(null, '', `${location.pathname}?${q}`);
};


export function Staff() {
  const { t, lang, setLang } = useLang();
  const tour = useStaffTournament(KEY);
  const [role, setRoleState] = useState<Role | null>(roleFromUrl);
  const [desk, setDeskState] = useState(deskFromUrl);
  const [dayId, setDayId] = useState<string | null>(null);
  const setRole = (r: Role | null, d = 0) => { saveRole(r, d); setRoleState(r); setDeskState(d); };
  const now = useClock(15000);
  const r = tour.reply;
  const s = r?.state;
  const day = s ? s.days.find(d => d.id === dayId) ?? runningDay(s) : null;

  const recTitle = s?.settings.weighIn && s.settings.events !== 'P' ? t('staffReceptionWeigh') : t('staffReception');
  const desks = s && day ? s.desks[day.id]?.count ?? 0 : 0;
  const title = role === 'waiting' ? t('staffWaiting') : role === 'reception' ? (desk && desk <= desks ? t('deskName', { n: desk }) : recTitle) : role === 'awards' ? t('staffAwards') : role ? t('schCourt', { n: role.court + 1 }) : t('staffTitle');
  return (
    <div className="staff">
      <header className="topbar">
        <b className="brand">{title}</b>
        <span className="tname">{s?.settings.name ?? ''}</span>
        <span className="spacer" />
        <span className="clocknow">{clock(now)}</span>
        {role && <button className="btn sm" onClick={() => setRole(null)}>{t('staffChange')}</button>}
        <select className="lang" value={lang} onChange={e => setLang(e.target.value as Lang)} aria-label={t('language')}>
          {(Object.keys(LANG_NAMES) as Lang[]).map(l => <option key={l} value={l}>{LANG_NAMES[l]}</option>)}
        </select>
      </header>
      {!KEY ? <div className="banner err">{t('staffNoKey')}</div>
        : tour.denied ? <div className="banner err">{t('staffDenied')}</div>
        : tour.conn === 'offline' && <div className="banner err">{t('offline')}</div>}
      {r?.practice && <div className="practicebar"><b>{t('practiceOn')}</b><span>{t('practiceStaff')}</span></div>}
      {s && day && !tour.denied && (
        <main className="staffmain">
          {s.days.length > 1 && (
            <div className="choice">
              {s.days.map((d, i) => <button key={d.id} className={d.id === day.id ? 'on' : ''} onClick={() => setDayId(d.id)}>{t('day', { n: i + 1 })}{d.date && ` ${d.date}`}</button>)}
            </div>
          )}
          {!role ? (
            <div className="rolepick">
              <p>{t('staffPick')}</p>
              <div className="rolegrid">
                {Array.from({ length: day.courts }, (_, c) => <button key={c} className="btn big" onClick={() => setRole({ court: c })}>{t('schCourt', { n: c + 1 })}</button>)}
                <button className="btn big" onClick={() => setRole('waiting')}>{t('staffWaiting')}</button>
                {desks ? Array.from({ length: desks }, (_, i) => <button key={`r${i}`} className="btn big" onClick={() => setRole('reception', i + 1)}>{t('deskName', { n: i + 1 })}</button>)
                  : <button className="btn big" onClick={() => setRole('reception')}>{recTitle}</button>}
                <button className="btn big" onClick={() => setRole('awards')}>{t('staffAwards')}</button>
              </div>
            </div>
          ) : (
            <DayView t={t} s={s} day={day} now={now} role={role} desk={desk} act={tour.act} />
          )}
        </main>
      )}
    </div>
  );
}

function DayView({ t, s, day, now, role, desk, act }: {
  t: T; s: State; day: Day; now: number; role: Role; desk: number; act: (a: Action, prev?: number | null) => Promise<void>;
}) {
  const live = dayUnderWay(s, day);
  const tt = useMemo(() => dayTimetable(s, day.id, live ? now : undefined), [s, day.id, live, now]);
  const es = useMemo(() => new Map(s.entries.map(e => [e.id, e])), [s.entries]);
  const athletes = useMemo(() => new Map(s.athletes.map(a => [a.id, a])), [s.athletes]);
  const set = s.settings;
  const queues = useMemo(() => (tt ? courtQueues(s, tt, Math.max(set.callAhead, set.waitAhead) + 1) : null), [s, tt, set.callAhead, set.waitAhead]);
  const [note, setNote] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  /** Sends one change and says how it went. */
  const send = async (a: Action, prev?: number | null, ok?: string) => {
    try {
      await act(a, prev);
      setNote(ok ? { kind: 'ok', text: ok } : null);
      return true;
    } catch (e) {
      const d = e instanceof ApiError ? e.refusal?.detail?.[0] : undefined;
      const text = e instanceof ApiError && e.reply.error === 'hqOnly' ? t('staffHqOnly')
        : e instanceof ApiError && e.reply.error === 'stale' ? t('staffStale')
        : d === 'laterBout' ? t('resLaterBout') : failText(e, t);
      setNote({ kind: 'err', text });
      return false;
    }
  };
  const caller = useCaller(t);
  const toggle = (it: WaitItem, id: string, here: boolean) => { void send({ t: 'arrived', categoryId: it.catId, bout: it.key, entryId: id, here, at: nowSec() }); };

  // HQ's notices, and calling HQ, on every role's page.
  const from = role === 'waiting' || role === 'reception' || role === 'awards' ? role : `c${role.court + 1}`;
  const top = (
    <>
      <NoticeBanner t={t} notices={s.notices} />
      <StaffHelp t={t} from={from} calls={s.calls} send={a => send(a)} />
    </>
  );

  // Reception works before there is a timetable. A desk that is no longer there shows everyone.
  const myDesk = desk && desk <= (s.desks[day.id]?.count ?? 0) ? desk : 0;
  if (role === 'reception') {
    return (
      <>
        {top}
        {note && <div className={`msg ${note.kind}`} onClick={() => setNote(null)}>{note.text}</div>}
        <p className="help">{t(set.weighIn && set.events !== 'P' ? 'recHelpWeigh' : 'recHelp')}</p>
        {myDesk > 0 && <p className="help"><b>{t('deskHelpStaff', { desk: t('deskName', { n: myDesk }) })}</b></p>}
        {desk > 0 && !myDesk && <div className="msg info">{t(s.desks[day.id] ? 'deskGone' : 'deskNoneToday', { n: desk })}</div>}
        <ReceptionBoard t={t} s={s} day={day} desk={myDesk} send={a => send(a)} />
      </>
    );
  }
  if (role === 'awards') {
    return (
      <>
        {top}
        {note && <div className={`msg ${note.kind}`} onClick={() => setNote(null)}>{note.text}</div>}
        <p className="help">{t('awHelp')}</p>
        <AwardsBoard t={t} s={s} day={day} send={a => send(a)} />
      </>
    );
  }
  if (!tt || !queues) return <>{top}<p className="muted">{t('staffNoPlan')}</p></>;
  const ctx: WaitCtx = { t, s, tt, es, athletes, now };

  return (
    <>
      {top}
      {note && <div className={`msg ${note.kind}`} onClick={() => setNote(null)}>{note.text}</div>}
      {role === 'waiting' ? (
        <>
          <p className="help">{t('staffWaitingHelp', { n: set.callAhead })}</p>
          <WaitBoard ctx={ctx} queues={queues} upTo={set.callAhead} onToggle={toggle} onCall={it => caller.call(ctx, it)} />
          {caller.bar}
        </>
      ) : role.court >= queues.length ? (
        <p className="muted">{t('staffNoCourt')}</p>
      ) : (
        <CourtView ctx={ctx} court={role.court} queue={queues[role.court]} send={send} toggle={toggle} es={es} athletes={athletes} />
      )}
    </>
  );
}

function CourtView({ ctx, court, queue, send, toggle, es, athletes }: {
  ctx: WaitCtx; court: number; queue: WaitItem[]; es: Map<string, Entry>; athletes: Map<string, Athlete>;
  send: (a: Action, prev?: number | null, ok?: string) => Promise<boolean>; toggle: (it: WaitItem, id: string, here: boolean) => void;
}) {
  const { t, s, tt } = ctx;
  const cur = queue[0];
  const next = queue.slice(1, s.settings.waitAhead + 1);
  const results = s.settings.resultEntry !== 'hq';
  const name = (id: string) => { const e = es.get(id); return e ? entryName(e, athletes) : '?'; };

  // The last results on this court, newest first, to undo a slip.
  const recent = useMemo(() => {
    const out: { at: number; no: string; text: string; undo: [Action, number] }[] = [];
    for (const b of tt.bouts) {
      if (b.court !== court) continue;
      const task = tt.M.tasks[b.task];
      const key = boutKey(task);
      if (task.label.kind === 'score') {
        for (const [id, sc] of Object.entries(s.scores[b.catId] ?? {})) {
          out.push({ at: sc.at, no: boutNo(b), text: `${name(id)} ${sc.score}`, undo: [{ t: 'score', categoryId: b.catId, entryId: id, score: null, at: sc.at }, sc.at] });
        }
      } else {
        const r = s.results[b.catId]?.[key];
        if (r) {
          const how = s.categories.find(c => c.id === b.catId)?.event === 'K' ? `・${t(METHOD_KEY[r.method])}` : '';
          out.push({ at: r.at, no: boutNo(b), text: `${name(r.winner)} ${t('resWin')}${how}${r.score ? ` ${r.score}` : ''}`, undo: [{ t: 'resultRemoved', categoryId: b.catId, bout: key }, r.at] });
        }
      }
    }
    return out.sort((a, b) => b.at - a.at).slice(0, 3);
  }, [tt, s, court]);

  return (
    <div className="courtview">
      {!cur ? <div className="subcard"><b>{t('staffDone')}</b></div> : (
        <section className="nowcard">
          <div className="small muted">{t('staffNow')}</div>
          <ItemHead ctx={ctx} it={cur} />
          <div className="nowsides">
            {cur.sides.map((_, i) => <Who key={i} ctx={ctx} it={cur} i={i} onToggle={toggle} big />)}
          </div>
          {results && <ResultPad key={`${cur.catId}|${cur.key}|${cur.sides.join(',')}`} t={t} it={cur} s={s} name={name} send={send} />}
          {!results && <p className="help">{t('staffHqOnly')}</p>}
        </section>
      )}
      {next.length > 0 && (
        <section className="subcard">
          <b>{t('staffNext')}</b>
          {next.map(it => (
            <div key={`${it.catId}|${it.key}|${it.sides.join(',')}`} className={`witem ${it.ready.includes('missing') ? 'missing' : ''}`}>
              <ItemHead ctx={ctx} it={it} />
              {it.sides.map((_, i) => <Who key={i} ctx={ctx} it={it} i={i} onToggle={toggle} />)}
            </div>
          ))}
        </section>
      )}
      <p className="help">{t('waitTapHelp')}</p>
      {results && recent.length > 0 && (
        <section className="subcard">
          <b>{t('staffRecent')}</b>
          {recent.map(x => (
            <div key={`${x.no}|${x.text}|${x.at}`} className="row recentrow">
              <b className="bno">{x.no}</b>
              <span className="grow small">{x.text} <span className="muted">{clock(x.at)}</span></span>
              <button className="btn sm" onClick={() => confirm(t('staffUndoConfirm')) && send(x.undo[0], x.undo[1])}>{t('staffUndo')}</button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

/** The result of the bout on now: who won and how (kyorugi), or the performer's score (poomsae). */
function ResultPad({ t, it, s, name, send }: {
  t: T; it: WaitItem; s: State; name: (id: string) => string; send: (a: Action, prev?: number | null, ok?: string) => Promise<boolean>;
}) {
  const [winner, setWinner] = useState<string | null>(null);
  const [method, setMethod] = useState<Method>('pts');
  const [score, setScore] = useState('');
  const [busy, setBusy] = useState(false);
  const no = boutNo(it.bout);

  if (it.bout.label.kind === 'score') {
    const id = it.sides[0]!;
    const x = score.trim().replace(',', '.');
    const n = /^\d{1,3}(\.\d{1,3})?$/.test(x) && Number(x) <= 100 ? Number(x) : null;
    const save = async () => {
      if (n === null) return;
      setBusy(true);
      const ok = await send({ t: 'score', categoryId: it.catId, entryId: id, score: n, at: nowSec() }, s.scores[it.catId]?.[id]?.at ?? null, t('staffSavedScore', { name: name(id), score: n }));
      setBusy(false);
      if (ok) setScore('');
    };
    return (
      <div className="resultpad">
        <div className="row nowrap">
          <input className={`field bigfield ${score && n === null ? 'bad' : ''}`} inputMode="decimal" value={score} placeholder={t('colScore')}
            onChange={e => setScore(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void save(); }} aria-label={t('colScore')} />
          <button className="btn primary big" disabled={n === null || busy} onClick={save}>{t('staffConfirm')}</button>
        </div>
        {score && n === null && <div className="err-text">{t('resBadScore')}</div>}
      </div>
    );
  }

  const known = it.sides.length === 2 && it.sides.every(x => x !== null);
  if (!known) return <p className="help">{t('staffWaitSides')}</p>;
  const sides = it.sides as string[];
  // Poomsae in a bracket: who won, and the scores if wanted; the ways of winning are kyorugi's.
  const kyorugi = s.categories.find(c => c.id === it.catId)?.event === 'K';
  const save = async () => {
    if (!winner) return;
    setBusy(true);
    const ok = await send({ t: 'result', categoryId: it.catId, bout: it.key, result: { winner, method, ...(score.trim() ? { score: score.trim() } : {}), at: nowSec() } },
      null, t('staffSaved', { no, name: name(winner) }));
    setBusy(false);
    if (ok) { setWinner(null); setScore(''); setMethod('pts'); }
  };
  return (
    <div className="resultpad">
      <div className="winpair">
        {sides.map((x, i) => (
          <button key={x} className={`bigwin ${i === 0 ? 'blue' : 'red'} ${winner === x ? 'on' : ''}`} onClick={() => setWinner(winner === x ? null : x)}>
            <span className="wlabel">{t(i === 0 ? 'staffBlueWins' : 'staffRedWins')}</span>
            <span className="small">{name(x)}</span>
          </button>
        ))}
      </div>
      {winner && (
        <>
          {kyorugi && <div className="methods">
            {METHODS.map(m => <button key={m} className={`chipbtn ${method === m ? 'on' : ''}`} onClick={() => setMethod(m)}>{t(METHOD_KEY[m])}</button>)}
          </div>}
          <div className="row nowrap">
            <input className="field bigfield" value={score} maxLength={20} placeholder={t(kyorugi ? 'resScoreK' : 'resScoreP')} onChange={e => setScore(e.target.value)} aria-label={t('resScore')} />
            <button className="btn primary big" disabled={busy} onClick={save}>{t('staffConfirm')}</button>
          </div>
        </>
      )}
    </div>
  );
}
