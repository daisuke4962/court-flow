// Venue monitors: big type on a dark screen, read from across the room. Every court's bout on now and the
// next two, with who is ready, and who should come to the waiting area; or, at a court's entrance, that
// court's bouts to come. Names are always shown inside the venue.
import {
  boutNo, clock,
  type PublicReply, type WaitItem,
} from '@court-flow/shared';
import type { T } from '../src/i18n.ts';
import { clubText, roundText, shownName } from '../src/names.ts';
import { aheadText } from '../src/Waiting.tsx';
import { useDay, type DayData } from './View.tsx';
import { NoticeBanner } from '../src/Messages.tsx';

const READY: Record<string, 'waitHere' | 'waitMissing' | 'waitElsewhere'> = { here: 'waitHere', missing: 'waitMissing', elsewhere: 'waitElsewhere' };

function Head({ t, d, title, offline }: { t: T; d: DayData; title: string; offline: boolean }) {
  return (
    <>
      <header className="mhead">
        <b>{d.s.settings.name}</b>
        <span>{title}</span>
        <span className="spacer" />
        {d.practice && <span className="mpractice">{t('practiceOn')}</span>}
        {offline && <span className="moff">{t('monOffline')}</span>}
        <span className="mclock">{clock(d.now)}</span>
      </header>
      <NoticeBanner t={t} notices={d.s.notices} className="mnotice" />
    </>
  );
}

/** One bout (or one performer) with both sides and whether they are ready. */
function MonItem({ t, d, it, big }: { t: T; d: DayData; it: WaitItem; big?: boolean }) {
  const cat = d.s.categories.find(c => c.id === it.catId);
  const kyorugi = it.bout.label.kind !== 'score';
  return (
    <div className={`mitem ${big ? 'big' : ''} ${it.ahead === 0 ? 'now' : ''}`}>
      <div className="mrow">
        <b className="mno">{boutNo(it.bout)}</b>
        <span className="mcat">{cat?.name} · {roundText(it.bout.label, t)}</span>
        <span className="spacer" />
        <span className="mahead">{aheadText(t, it, d.now)}</span>
      </div>
      {it.sides.map((id, i) => {
        const e = id ? d.es.get(id) : undefined;
        const name = shownName(e, d.athletes);
        const f = it.bout.feeds[i];
        const from = !id && f && (f.k === 'win' || f.k === 'lose') && d.tt ? d.tt.byTask[f.task] : undefined;
        const r = it.ready[i];
        return (
          <div key={i} className={`mside ${r}`}>
            {kyorugi && <span className={`mcorner ${i === 0 ? 'blue' : 'red'}`}>{t(i === 0 ? 'colBlue' : 'colRed')}</span>}
            {id ? <span className="mname">{name || (e ? clubText(e, d.athletes) : '?')}{name && e && <small> {clubText(e, d.athletes)}</small>}</span>
              : <span className="mname dim">{from ? t(f!.k === 'win' ? 'sideWinner' : 'sideLoser', { no: boutNo(from) }) : t('sideTbd')}</span>}
            {READY[r] && <span className={`wchip ${r}`}>{t(READY[r])}</span>}
          </div>
        );
      })}
    </div>
  );
}

export function MonitorAll({ t, reply, now, offline }: { t: T; reply: PublicReply; now: number; offline: boolean }) {
  const d = useDay(reply, now);
  if (!d.tt || !d.queues) return <div className="monitor"><Head t={t} d={d} title={t('monAll')} offline={offline} /><p className="mempty">{t('staffNoPlan')}</p></div>;
  const C = d.queues.length;
  const cols = C <= 2 ? C : C <= 4 ? 2 : C <= 6 ? 3 : 4;
  const callAhead = d.s.settings.callAhead;
  // Who should come to the waiting area: not here yet, within the call.
  const calls = d.queues.flat().filter(it => it.ahead <= callAhead).flatMap(it => it.sides.map((id, i) => ({ it, id, r: it.ready[i] })))
    .filter(x => x.id && x.r === 'missing').sort((a, b) => a.it.ahead - b.it.ahead || a.it.start - b.it.start);
  return (
    <div className="monitor">
      <Head t={t} d={d} title={t('monAll')} offline={offline} />
      <div className="mbody">
        <div className="mgrid" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
          {d.queues.map((q, c) => (
            <section key={c} className="mcourt">
              <h2>{t('schCourt', { n: c + 1 })}{q.length > 0 && <small> {t('prgLeft', { n: new Set(q.map(x => x.bout.task)).size })}</small>}</h2>
              {!q.length && <p className="mempty">{t('waitNoBouts')}</p>}
              {q.slice(0, 3).map(it => <MonItem key={`${it.catId}|${it.key}|${it.sides.join(',')}`} t={t} d={d} it={it} />)}
            </section>
          ))}
        </div>
        <aside className="mcall">
          <h2>{t('monCall')}</h2>
          <p className="msub">{t('monCallHelp', { n: callAhead })}</p>
          {!calls.length && <p className="mempty">{t('monCallNone')}</p>}
          {calls.slice(0, 16).map(({ it, id }) => {
            const e = d.es.get(id!);
            return (
              <div key={`${it.catId}|${it.key}|${id}`} className={`mcallrow ${it.ahead <= 1 ? 'soon' : ''}`}>
                <b className="mno">{boutNo(it.bout)}</b>
                <span className="mname">{shownName(e, d.athletes) || '?'}<small> {e ? clubText(e, d.athletes) : ''}</small></span>
                <span className="mahead">{aheadText(t, it, d.now)}</span>
              </div>
            );
          })}
          {calls.length > 16 && <p className="msub">{t('monMore', { n: calls.length - 16 })}</p>}
        </aside>
      </div>
    </div>
  );
}

export function MonitorCourt({ t, reply, now, court, offline }: { t: T; reply: PublicReply; now: number; court: number; offline: boolean }) {
  const d = useDay(reply, now);
  const title = t('schCourt', { n: court + 1 });
  const q = d.queues?.[court];
  if (!d.tt || !q) return <div className="monitor"><Head t={t} d={d} title={title} offline={offline} /><p className="mempty">{t(d.tt ? 'staffNoCourt' : 'staffNoPlan')}</p></div>;
  return (
    <div className="monitor one">
      <Head t={t} d={d} title={title} offline={offline} />
      <div className="mone">
        {!q.length && <p className="mempty">{t('staffDone')}</p>}
        {q[0] && <MonItem t={t} d={d} it={q[0]} big />}
        <div className="mnext">
          {q.slice(1, 5).map(it => <MonItem key={`${it.catId}|${it.key}|${it.sides.join(',')}`} t={t} d={d} it={it} />)}
        </div>
      </div>
    </div>
  );
}
