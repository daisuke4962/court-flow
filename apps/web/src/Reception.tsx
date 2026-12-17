// Reception, as the reception desk's device and HQ show it: everyone competing on the day, by club, with
// a button for who has come and, where the tournament weighs, their weight against their category.
// HQ adds what only HQ decides (withdrawing who never came, moving or letting a weight stand) through
// `extra`. Where reception is split over desks, a desk's device shows its own competitors; a search
// still finds everyone, marked with their own desk.
import { useMemo, useState, type ReactNode } from 'react';
import {
  clock, desksOfRows, receptionCounts, receptionRows,
  type Action, type Category, type Day, type ReceptionRow, type State,
} from '@court-flow/shared';
import type { T } from './i18n.ts';
import { nowSec } from './clock.ts';

export type Filter = 'all' | 'missing' | 'here' | 'todo' | 'off';

/** For searching: width, case and spaces ignored, katakana read as hiragana. */
export const fold = (x: string) => x.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
  .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));

/** "33kg 超〜37kg", "37kg まで", "65kg 超". */
export function bandText(t: T, c: Category): string {
  if (c.weightOver !== null && c.weightUpTo !== null) return t('recBandBoth', { over: c.weightOver, up: c.weightUpTo });
  return c.weightUpTo !== null ? t('recBandUp', { up: c.weightUpTo }) : t('recBandOver', { over: c.weightOver ?? 0 });
}

/** A weight as typed ("36.5", "３６，５", "36.5kg"), or null if it is not one. */
export function readKg(x: string): number | null {
  const v = x.normalize('NFKC').trim().replace(',', '.').replace(/\s*kg$/i, '');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(v)) return null;
  const n = Number(v);
  return n >= 10 && n <= 250 ? n : null;
}

/** What the scales said, in words. */
export function weighText(t: T, r: ReceptionRow): string {
  const b = r.band;
  if (!b) return '';
  if (r.weigh === 'over') return t('recOver', { limit: b.weightUpTo ?? 0, off: r.off });
  if (r.weigh === 'under') return t('recUnder', { limit: b.weightOver ?? 0 });
  if (r.weigh === 'allowed') return t('recAllowed');
  return t('recOk');
}

export function ReceptionBoard({ t, s, day, desk = 0, send, extra }: {
  t: T; s: State; day: Day;
  /** The desk whose competitors are listed; 0 for everyone. */
  desk?: number;
  /** Sends one change; true when it was recorded (a refusal is shown by the caller). */
  send: (a: Action) => Promise<boolean>;
  /** What HQ adds under a row; `filter` is the list shown ("missing" while looking for who never came). */
  extra?: (r: ReceptionRow, filter: Filter) => ReactNode;
}) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const all = useMemo(() => receptionRows(s, day.id), [s, day.id]);
  const plan = s.desks[day.id] ?? null;
  const desks = useMemo(() => (plan ? desksOfRows(s, day.id, all) : null), [s, day.id, all, plan]);
  const mine = desk > 0 && desks ? desk : 0;
  const rows = useMemo(() => (mine ? all.filter(r => desks!.get(r.athlete.id) === mine) : all), [all, desks, mine]);
  const counts = receptionCounts(rows);
  const weighing = s.settings.weighIn && counts.toWeigh > 0;
  const clubs = useMemo(() => {
    const m = new Map<string, { here: number; total: number }>();
    for (const r of rows) {
      const x = m.get(r.athlete.club) ?? { here: 0, total: 0 };
      x.total++;
      if (r.checkin) x.here++;
      m.set(r.athlete.club, x);
    }
    return m;
  }, [rows]);

  const fq = fold(q);
  const keep = (r: ReceptionRow) =>
    (!fq || [r.athlete.name, r.athlete.kana, r.athlete.club].some(x => fold(x).includes(fq)))
    && (filter === 'all' || (filter === 'missing' ? !r.checkin : filter === 'here' ? !!r.checkin
      : filter === 'todo' ? r.weigh === 'todo' : r.weigh === 'over' || r.weigh === 'under'));
  const groups: { club: string; rows: ReceptionRow[] }[] = [];
  // A search looks through every desk, so someone at the wrong one is still found.
  for (const r of (fq ? all : rows).filter(keep)) {
    const last = groups[groups.length - 1];
    if (last && last.club === r.athlete.club) last.rows.push(r); else groups.push({ club: r.athlete.club, rows: [r] });
  }

  const arrive = (r: ReceptionRow) => send({ t: 'checkin', dayId: day.id, athleteId: r.athlete.id, here: true, at: nowSec() });
  const undo = (r: ReceptionRow) => {
    if (confirm(t('recUndoConfirm', { name: r.athlete.name }))) void send({ t: 'checkin', dayId: day.id, athleteId: r.athlete.id, here: false, at: nowSec() });
  };
  const editable = (r: ReceptionRow) => !mine || desks?.get(r.athlete.id) === mine;
  const allIn = async (club: string, rs: ReceptionRow[]) => {
    const todo = rs.filter(r => editable(r) && !r.checkin);
    if (!todo.length || !confirm(t('recClubAllConfirm', { club: club || t('recNoClub'), n: todo.length }))) return;
    for (const r of todo) if (!(await arrive(r))) break;
  };

  const filters: [Filter, string][] = [
    ['all', t('recAll')], ['missing', t('recMissing')], ['here', t('recHere')],
    ...(weighing ? [['todo', t('recTodo')], ['off', t('recOff')]] as [Filter, string][] : []),
  ];

  return (
    <div className="reception">
      <div className="row reccounts">
        <span className="tag">{t('recCountHere', { n: counts.here, total: counts.total })}</span>
        {weighing && <span className="tag">{t('recCountWeigh', { n: counts.weighed, total: counts.toWeigh })}</span>}
        {weighing && counts.off > 0 && <button className="tag bad" onClick={() => setFilter('off')}>{t('recCountOff', { n: counts.off })}</button>}
      </div>
      <input className="field" type="search" value={q} placeholder={t('recSearch')} onChange={e => setQ(e.target.value)} aria-label={t('recSearch')} />
      <div className="choice">
        {filters.map(([v, label]) => <button key={v} className={filter === v ? 'on' : ''} onClick={() => setFilter(v)}>{label}</button>)}
      </div>
      {!groups.length && <p className="muted">{rows.length ? t('recNone') : t('recNobody')}</p>}
      {groups.map(g => {
        const c = clubs.get(g.club) ?? { here: g.rows.filter(r => r.checkin).length, total: g.rows.length };
        return (
          <section key={g.club} className="recclub">
            <div className="row recclubhead">
              <b className="grow">{g.club || t('recNoClub')}</b>
              <span className="small muted">{c.here} / {c.total}</span>
              {g.rows.some(r => editable(r) && !r.checkin) && <button className="btn sm clubAll" onClick={() => allIn(g.club, g.rows)}>{t('recClubAll')}</button>}
            </div>
            {g.rows.map(r => {
              const off = r.weigh === 'over' || r.weigh === 'under';
              return (
                <div key={r.athlete.id} className={`recrow${r.checkin ? ' here' : ''}${off ? ' recoff' : ''}`}>
                  <div className="row nowrap">
                    <div className="grow">
                      <b>{r.athlete.name}</b>{r.athlete.kana && <span className="muted small"> {r.athlete.kana}</span>}
                      {desks && (!mine || desks.get(r.athlete.id) !== mine) && (
                        <span className={`tag desktag${mine ? ' warn' : ''}`}>{mine ? t('deskOther', { desk: t('deskName', { n: desks.get(r.athlete.id) ?? 1 }) }) : t('deskName', { n: desks.get(r.athlete.id) ?? 1 })}</span>
                      )}
                      <div className="small muted">{r.cats.map(x => x.name).join('・') || t('recNoCat')}</div>
                    </div>
                    {editable(r) && (r.checkin ? (
                      <>
                        <span className="ok-text small recok">✓ {t('recArrived', { t: clock(r.checkin.at) })}</span>
                        <button className="btn sm ghost" onClick={() => undo(r)}>{t('recUndo')}</button>
                      </>
                    ) : <button className="btn primary" onClick={() => void arrive(r)}>{t('recArrive')}</button>)}
                  </div>
                  {editable(r) && r.weigh !== 'none' && <WeighLine key={`${r.checkin?.kg}`} t={t} r={r} send={kg => send({ t: 'checkin', dayId: day.id, athleteId: r.athlete.id, here: true, at: nowSec(), kg })} />}
                  {extra?.(r, filter)}
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}

/** The competitor's category and limit, then the weight box, or the weight recorded and what it means. */
function WeighLine({ t, r, send }: { t: T; r: ReceptionRow; send: (kg: number) => Promise<boolean> }) {
  const kg = r.checkin?.kg;
  const [editing, setEditing] = useState(kg === undefined);
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  const n = readKg(v);
  const band = r.band!;
  const save = async () => {
    if (n === null || busy) return;
    setBusy(true);
    const ok = await send(n);
    setBusy(false);
    if (ok) { setV(''); setEditing(false); }
  };
  const tone = r.weigh === 'ok' ? 'ok' : r.weigh === 'allowed' ? 'warn' : 'bad';
  return (
    <div className="recweigh">
      <span className="small">{t('recBand', { band: bandText(t, band) })}</span>
      {editing ? (
        <span className="row nowrap">
          <input className={`field kgfield${v && n === null ? ' bad' : ''}`} inputMode="decimal" value={v} placeholder={t('recKg')} aria-label={t('recKg')}
            onChange={e => setV(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void save(); }} />
          <button className="btn primary sm" disabled={n === null || busy} onClick={save}>{t('recSave')}</button>
          {kg !== undefined && <button className="btn sm ghost" onClick={() => { setEditing(false); setV(''); }}>{t('cancel')}</button>}
        </span>
      ) : (
        <span className="row nowrap">
          <b>{kg}kg</b>
          <span className={`tag ${tone}`}>{weighText(t, r)}</span>
          <button className="btn sm ghost" onClick={() => setEditing(true)}>{t('recFix')}</button>
        </span>
      )}
      {v && n === null && <div className="err-text">{t('recBadKg')}</div>}
    </div>
  );
}
