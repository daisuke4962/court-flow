// HQ's view of reception: the same list the reception desk works on (HQ can tick people in too), with
// what only HQ decides: withdrawing a competitor who never came, and for a weight outside its category,
// moving them to a category that fits or letting the weight stand.
import { useEffect, useMemo, useState } from 'react';
import {
  ageBaseDate, athleteMisfit, receptionRows, type Action, type ReceptionRow, type StateReply,
} from '@court-flow/shared';
import { failText } from '../src/api.ts';
import { dayUnderWay, nowSec, runningDay, today } from '../src/clock.ts';
import type { T } from '../src/i18n.ts';
import { bandText, ReceptionBoard, type Filter } from '../src/Reception.tsx';
import { printPage } from '../src/print.ts';
import { DeskEditor, DeskSigns } from './Desks.tsx';
import { RandomSheet, RandomWeighPanel } from './RandomWeigh.tsx';
import { Seg } from './CategoryDialog.tsx';

export function ReceptionPage({ t, reply, act }: { t: T; reply: StateReply; act: (...a: Action[]) => Promise<void> }) {
  const s = reply.state;
  const [dayId, setDayId] = useState(() => runningDay(s).id);
  const day = s.days.find(d => d.id === dayId) ?? s.days[0];
  const [note, setNote] = useState<{ kind: 'ok' | 'err' | 'info'; text: string } | null>(null);
  const live = dayUnderWay(s, day);
  const on = ageBaseDate(s.settings, s.days, today());
  const first = s.days[0].id;
  const rows = useMemo(() => receptionRows(s, day.id), [s, day.id]);
  const plan = s.desks[day.id] ?? null;
  // Which desk's competitors the list shows (0: everyone).
  const [desk, setDesk] = useState(0);
  const shownDesk = plan && desk <= plan.count ? desk : 0;
  // The desk signs, put on the page (out of sight) while they print.
  const [printing, setPrinting] = useState<false | 'desks' | 'random'>(false);
  // The desk work, or the random weigh-in (kyorugi only).
  const [tab, setTab] = useState<'desk' | 'random'>('desk');
  const shownTab = s.settings.events === 'P' ? 'desk' : tab;
  useEffect(() => {
    if (!printing) return;
    let live = true;
    const id = setTimeout(() => {
      printPage(`${s.settings.name || t('untitled')}_${t(printing === 'random' ? 'rwSheetTitle' : 'deskPrint')}`)
        .catch(() => setNote({ kind: 'err', text: t('saveFailed') }))
        .finally(() => { if (live) setPrinting(false); });
    }, 100);
    return () => { live = false; clearTimeout(id); };
  }, [printing, s.settings.name, t]);
  const dayKyorugi = useMemo(() => s.categories.filter(c => c.event === 'K' && c.type === 'single' && (c.dayId || first) === day.id), [s.categories, first, day.id]);

  const send = async (...a: Action[]) => {
    try { await act(...a); return true; } catch (e) { setNote({ kind: 'err', text: failText(e, t) }); return false; }
  };

  const withdraw = async (r: ReceptionRow) => {
    const singles = r.entries.filter(e => e.type === 'single');
    const groups = r.entries.length - singles.length;
    if (!singles.length) { setNote({ kind: 'info', text: t('recWithdrawPairs') }); return; }
    if (!confirm(t('recWithdrawConfirm', { name: r.athlete.name, n: singles.length }) + (groups ? `\n${t('recWithdrawPairs')}` : ''))) return;
    if (await send(...singles.map((e): Action => ({ t: 'withdrawn', entryId: e.id, withdrawn: true })))) setNote({ kind: 'ok', text: t('recWithdrawn', { name: r.athlete.name }) });
  };

  const move = async (r: ReceptionRow, catId: string) => {
    const c = dayKyorugi.find(x => x.id === catId);
    const kg = r.checkin?.kg;
    const e = r.entries.find(x => x.event === 'K' && x.type === 'single' && s.assigned[x.id] === r.band?.id);
    if (!c || kg === undefined || !e) return;
    if (!confirm(t('recMoveConfirm', { name: r.athlete.name, cat: c.name, kg }))) return;
    const ok = await send({ t: 'athlete', athlete: { ...r.athlete, weight: kg } }, { t: 'assign', changes: [[e.id, c.id]] });
    if (ok) setNote({ kind: s.draws[c.id]?.locked ? 'info' : 'ok', text: t(s.draws[c.id]?.locked ? 'recMoveLocked' : 'recMoved', { name: r.athlete.name, cat: c.name }) });
  };

  const allow = (r: ReceptionRow, yes: boolean) => send({ t: 'checkin', dayId: day.id, athleteId: r.athlete.id, here: true, at: nowSec(), allow: yes });

  // Withdrawing is offered while HQ looks at who has not come (the "not yet" list), on the day.
  const extra = (r: ReceptionRow, filter: Filter) => {
    const offerWithdraw = !r.checkin && live && filter === 'missing';
    const off = r.weigh === 'over' || r.weigh === 'under';
    const kg = r.checkin?.kg;
    const fits = off && kg !== undefined
      ? dayKyorugi.filter(c => c.id !== r.band?.id && athleteMisfit(c, { ...r.athlete, weight: kg }, on) === null)
      : [];
    if (!off && r.weigh !== 'allowed' && !offerWithdraw) return null;
    return (
      <div className="row recextra">
        {offerWithdraw && <button className="btn sm" onClick={() => withdraw(r)}>{t('recWithdraw')}</button>}
        {off && (fits.length ? (
          <select className="field" style={{ width: 'auto' }} value="" onChange={e => e.target.value && move(r, e.target.value)} aria-label={t('recMove')}>
            <option value="">{t('recMove')}</option>
            {fits.map(c => <option key={c.id} value={c.id}>{c.name}（{bandText(t, c)}）</option>)}
          </select>
        ) : <span className="small muted">{t('recNoFit')}</span>)}
        {off && <button className="btn sm" onClick={() => allow(r, true)}>{t('recAllow')}</button>}
        {r.weigh === 'allowed' && <button className="btn sm ghost" onClick={() => allow(r, false)}>{t('recAllowUndo')}</button>}
      </div>
    );
  };

  return (
    <div className="receptionpage">
      {printing === 'desks' && <div className="deskprint"><DeskSigns t={t} s={s} day={day} rows={rows} /></div>}
      {printing === 'random' && <div className="deskprint"><RandomSheet t={t} s={s} day={day} /></div>}
      <div className="noprint">
      {s.settings.events !== 'P' && <Seg value={shownTab} onChange={setTab} options={[['desk', t('recTabDesk')], ['random', t('recTabRandom')]]} />}
      {shownTab === 'desk' && <p className="help">{t('recHqHelp')}</p>}
      {shownTab === 'desk' && s.settings.events !== 'P' && !s.settings.weighIn && <p className="help">{t('recWeighOff')}</p>}
      {s.days.length > 1 && (
        <div className="choice">
          {s.days.map((d, i) => <button key={d.id} className={d.id === day.id ? 'on' : ''} onClick={() => setDayId(d.id)}>{t('day', { n: i + 1 })}{d.date && ` ${d.date}`}</button>)}
        </div>
      )}
      {note && <div className={`msg ${note.kind}`} onClick={() => setNote(null)}>{note.text}</div>}
      {shownTab === 'random' && <RandomWeighPanel t={t} s={s} day={day} send={send} onPrint={() => setPrinting('random')} />}
      {shownTab === 'desk' && <>
      <DeskEditor t={t} s={s} day={day} rows={rows} send={a => send(a)} onPrint={() => setPrinting('desks')} />
      {plan && (
        <div className="choice">
          <button className={shownDesk === 0 ? 'on' : ''} onClick={() => setDesk(0)}>{t('deskAll')}</button>
          {Array.from({ length: plan.count }, (_, i) => <button key={i} className={shownDesk === i + 1 ? 'on' : ''} onClick={() => setDesk(i + 1)}>{t('deskName', { n: i + 1 })}</button>)}
        </div>
      )}
      <ReceptionBoard t={t} s={s} day={day} desk={shownDesk} send={a => send(a)} extra={extra} />
      </>}
      </div>
    </div>
  );
}
