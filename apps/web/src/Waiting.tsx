// The waiting status, as HQ and staff devices show it: each court's bouts to come with every competitor
// marked 待機完了 (here), 未完了 (not here yet, in a strong colour) or 他コートで試合中 (on another court
// now). Tapping a name marks them here, or takes it back.
import {
  boutNo, clock,
  type Athlete, type DayTimetable, type Entry, type Readiness, type State, type WaitItem,
} from '@court-flow/shared';
import type { Key, T } from './i18n.ts';
import { clubText, roundText, shownName } from './names.ts';

export interface WaitCtx {
  t: T;
  s: State;
  tt: DayTimetable;
  es: Map<string, Entry>;
  athletes: Map<string, Athlete>;
  /** The time now: the first bout counts as on court only once it is due. */
  now: number;
}

const READY_KEY: Record<Readiness, Key> = { here: 'waitHere', missing: 'waitMissing', elsewhere: 'waitElsewhere', tbd: 'sideTbd' };

/** "あと2試合"; for the first, "コート上" once it is due (within 5 minutes), else "次". */
export const aheadText = (t: T, it: WaitItem, now: number) =>
  (it.ahead > 0 ? t('waitAhead', { n: it.ahead }) : it.start - now <= 300 ? t('waitOnCourt') : t('waitNext'));

/** What the item is: bout number, time, category and round (a performer's place in the group). */
export function ItemHead({ ctx, it, showCourt, onCall }: { ctx: WaitCtx; it: WaitItem; showCourt?: boolean; onCall?: (it: WaitItem) => void }) {
  const { t, s } = ctx;
  const cat = s.categories.find(c => c.id === it.catId);
  const group = it.bout.label.kind === 'score';
  const place = group ? (s.draws[it.catId]?.slots ?? []).filter(Boolean).indexOf(it.sides[0]) + 1 : 0;
  return (
    <div className="row witemhead">
      <b className="bno">{boutNo(it.bout)}</b>
      {showCourt && <span className="tag">{t('schCourt', { n: it.court + 1 })}</span>}
      <span className="small">{clock(it.start)}</span>
      <span className="grow small">{cat?.name ?? '?'} · {roundText(it.bout.label, t)}{group && place > 0 && ` · ${t('waitPerformer', { n: place })}`}</span>
      <span className={`small ${it.ahead <= 1 ? 'warn-text' : 'muted'}`}>{aheadText(t, it, ctx.now)}</span>
      {onCall && it.sides.some(Boolean) && <button className="btn sm callbtn" onClick={() => onCall(it)} title={t('callHelp')}>🔊 {t('callBtn')}</button>}
    </div>
  );
}

/**
 * One competitor (or a side not known yet) with their status. With `onToggle`, tapping marks them here
 * or takes it back.
 */
export function Who({ ctx, it, i, onToggle, big }: { ctx: WaitCtx; it: WaitItem; i: number; onToggle?: (it: WaitItem, entryId: string, here: boolean) => void; big?: boolean }) {
  const { t, tt, es, athletes } = ctx;
  const id = it.sides[i];
  const r = it.ready[i];
  const kyorugi = it.bout.label.kind !== 'score';
  const corner = kyorugi ? <span className={`corner ${i === 0 ? 'blue' : 'red'}`}>{t(i === 0 ? 'colBlue' : 'colRed')}</span> : null;
  if (!id) {
    const f = it.bout.feeds[i];
    const from = f && (f.k === 'win' || f.k === 'lose') ? tt.byTask[f.task] : undefined;
    return (
      <div className={`who tbd ${big ? 'big' : ''}`}>
        {corner}<span className="grow muted">{from ? t(f!.k === 'win' ? 'sideWinner' : 'sideLoser', { no: boutNo(from) }) : t('sideTbd')}</span>
      </div>
    );
  }
  const e = es.get(id);
  const here = r === 'here' || ctx.s.arrivals[it.catId]?.[it.key]?.[id] !== undefined;
  const body = (
    <>
      {corner}
      <span className="grow">{shownName(e, athletes) ? <><b>{shownName(e, athletes)}</b> <span className="small muted">{e ? clubText(e, athletes) : ''}</span></> : <b>{e ? clubText(e, athletes) : '?'}</b>}</span>
      <span className={`wchip ${r}`}>{t(READY_KEY[r])}</span>
    </>
  );
  return onToggle
    ? <button className={`who ${r} ${big ? 'big' : ''}`} onClick={() => onToggle(it, id, !here)} aria-pressed={here}>{body}</button>
    : <div className={`who ${r} ${big ? 'big' : ''}`}>{body}</div>;
}

/** Each court's items up to `upTo` bouts ahead, a column per court. */
export function WaitBoard({ ctx, queues, courts, upTo, onToggle, onCall }: {
  ctx: WaitCtx; queues: WaitItem[][]; courts?: number[]; upTo: number; onToggle?: (it: WaitItem, entryId: string, here: boolean) => void;
  /** Reads the bout's call aloud (a button on each item). */
  onCall?: (it: WaitItem) => void;
}) {
  const { t } = ctx;
  const list = courts ?? queues.map((_, c) => c);
  return (
    <div className="waitboard">
      {list.map(c => {
        const items = queues[c].filter(it => it.ahead <= upTo);
        return (
          <section key={c} className="waitcourt">
            <h3>{t('schCourt', { n: c + 1 })}</h3>
            {!items.length && <p className="muted small">{t('waitNoBouts')}</p>}
            {items.map(it => (
              <div key={`${it.catId}|${it.key}|${it.sides.join(',')}`} className={`witem ${it.ready.includes('missing') ? 'missing' : ''}`}>
                <ItemHead ctx={ctx} it={it} onCall={onCall} />
                {it.sides.map((_, i) => <Who key={i} ctx={ctx} it={it} i={i} onToggle={onToggle} />)}
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}

/** HQ's alerts: competitors not here yet close to their bout. HQ decides what to do. */
export function WaitAlerts({ ctx, alerts, onCall }: { ctx: WaitCtx; alerts: WaitItem[]; onCall?: (it: WaitItem) => void }) {
  const { t, es, athletes } = ctx;
  if (!alerts.length) return null;
  return (
    <div className="msg err waitalerts">
      <b>{t('waitAlertsTitle')}</b>
      {alerts.map(it => (
        <div key={`${it.catId}|${it.key}|${it.sides.join(',')}`} className="small">
          <b>{boutNo(it.bout)}</b> {t('schCourt', { n: it.court + 1 })} · {aheadText(t, it, ctx.now)} ·{' '}
          {it.sides.filter((id, i) => id && it.ready[i] === 'missing').map(id => `${shownName(es.get(id!), athletes)}（${clubText(es.get(id!)!, athletes)}）`).join('、')}
          {onCall && <> <button className="btn sm callbtn" onClick={() => onCall(it)}>🔊 {t('callBtn')}</button></>}
        </div>
      ))}
    </div>
  );
}
