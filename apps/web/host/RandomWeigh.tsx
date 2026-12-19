// HQ's random weigh-in (WT Article 9.2): how many to draw in each kyorugi weight category (the rule's
// number, or the technical delegate's own), the draw itself, each drawn contestant's weight, and the
// list to put up and to weigh from. Disqualifying one who fails or does not come is HQ's decision,
// made here with a button (a withdrawal), never by itself.
import { useMemo, useState } from 'react';
import {
  drawRandom, randomCategories, randomLimit, randomPool, randomStarted, randomStatus, ruleCount,
  type Action, type Category, type Day, type RandomDraw, type RandomStatus, type State,
} from '@court-flow/shared';
import { nowSec } from '../src/clock.ts';
import type { T } from '../src/i18n.ts';
import { readKg } from '../src/Reception.tsx';
import { Seg } from './CategoryDialog.tsx';

/** A number in [0, 1) from the browser's cryptographic generator. */
const cryptoRandom = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

const hhmm = (sec: number) => `${String(Math.floor(sec / 3600) % 24).padStart(2, '0')}:${String(Math.floor(sec / 60) % 60).padStart(2, '0')}`;
const minutes = (x: string) => { const m = /^(\d{1,2}):(\d{2})$/.exec(x); return m ? +m[1] * 60 + +m[2] : null; };
const STATUS_TAG: Record<RandomStatus, string> = { todo: 'off', ok: 'ok', over: 'bad', absent: 'bad' };

function who(s: State, entryId: string) {
  const e = s.entries.find(x => x.id === entryId);
  const a = e && s.athletes.find(x => x.id === e.athleteIds[0]);
  return { e, name: a?.name || e?.label || '—', club: a?.club ?? '' };
}

type Mode = 'rule' | 'same' | 'each';

export function RandomWeighPanel({ t, s, day, send, onPrint }: {
  t: T; s: State; day: Day;
  send: (...a: Action[]) => Promise<boolean>;
  onPrint: () => void;
}) {
  const cats = useMemo(() => randomCategories(s, day.id), [s, day.id]);
  const pools = useMemo(() => new Map(cats.map(c => [c.id, randomPool(s, c)])), [s, cats]);
  const [mode, setMode] = useState<Mode>('rule');
  const [same, setSame] = useState(2);
  const [each, setEach] = useState<Record<string, number>>({});
  const tol = s.settings.weighTolerance;

  /** How many the TD wants drawn in a category, never more than can be drawn. */
  const wanted = (c: Category) => {
    const n = pools.get(c.id)!.length;
    const k = mode === 'rule' ? ruleCount(n) : mode === 'same' ? same : each[c.id] ?? ruleCount(n);
    return Math.max(0, Math.min(n, k));
  };
  const undrawn = cats.filter(c => !s.random[c.id] && wanted(c) > 0);
  const drawn = cats.filter(c => s.random[c.id]);

  const makeDraw = (c: Category): RandomDraw => {
    const pool = pools.get(c.id)!;
    return { at: nowSec(), rule: ruleCount(pool.length), pool, picked: drawRandom(pool, wanted(c), cryptoRandom) };
  };
  const drawAll = () => {
    if (!undrawn.length) return;
    const total = undrawn.reduce((n, c) => n + wanted(c), 0);
    if (!confirm(t('rwDrawAllConfirm', { cats: undrawn.length, n: total }))) return;
    void send(...undrawn.map((c): Action => ({ t: 'randomDraw', categoryId: c.id, draw: makeDraw(c) })));
  };
  const drawOne = (c: Category) => {
    const again = !!s.random[c.id];
    if (again && !confirm(t('rwRedrawConfirm', { cat: c.name }))) return;
    void send({ t: 'randomDraw', categoryId: c.id, draw: makeDraw(c) });
  };
  const undo = (c: Category) => confirm(t('rwUndoConfirm', { cat: c.name })) && void send({ t: 'randomDraw', categoryId: c.id, draw: null });

  // The rule's timing (9.2): drawn at most 2 hours before the start, weighed by 30 minutes before.
  const start = minutes(day.start);
  const timing = start !== null ? t('rwTiming', { start: day.start, from: hhmm(((start - 120 + 1440) % 1440) * 60), by: hhmm(((start - 30 + 1440) % 1440) * 60) }) : '';

  return (
    <div className="rwpanel">
      <p className="help">{t('rwHelp')}</p>
      {timing && <p className="help">{timing}</p>}
      {!cats.length ? <p className="muted">{t('rwNone')}</p> : (
        <section className="subcard">
          <div className="row">
            <b className="grow">{t('rwCountTitle')}</b>
            <Seg value={mode} onChange={setMode} options={[['rule', t('rwModeRule')], ['same', t('rwModeSame')], ['each', t('rwModeEach')]]} />
            {mode === 'same' && (
              <label className="row nowrap small">{t('rwSameLabel')}
                <input className="field narrow" type="number" min={1} max={99} value={same} onChange={e => setSame(Math.max(1, Math.min(99, Math.floor(+e.target.value) || 1)))} />
              </label>
            )}
          </div>
          {mode !== 'rule' && <p className="small muted">{t('rwTdNote')}</p>}
          <div className="tablewrap">
            <table className="table rwtable">
              <thead><tr><th>{t('rwCat')}</th><th>{t('rwLimit')}</th><th>{t('rwPool')}</th><th>{t('rwRule')}</th><th>{t('rwDraw')}</th><th /></tr></thead>
              <tbody>
                {cats.map(c => {
                  const pool = pools.get(c.id)!;
                  const d = s.random[c.id];
                  const started = randomStarted(s, c.id);
                  return (
                    <tr key={c.id}>
                      <td>{c.name}</td>
                      <td className="nowrap">{t('rwLimitText', { up: c.weightUpTo ?? 0, limit: randomLimit(c, tol) })}</td>
                      <td>{pool.length}</td>
                      <td>{ruleCount(pool.length)}</td>
                      <td>
                        {d ? <span>{t('rwDrawn', { n: d.picked.length, at: hhmm(d.at) })}{d.picked.length !== d.rule && <span className="tag warn">{t('rwByTd')}</span>}</span>
                          : mode === 'each' ? (
                            <input className="field narrow" type="number" min={0} max={pool.length} value={wanted(c)} aria-label={t('rwDraw')}
                              onChange={e => setEach({ ...each, [c.id]: Math.max(0, Math.floor(+e.target.value) || 0) })} />
                          ) : wanted(c)}
                      </td>
                      <td className="nowrap">
                        {!d && wanted(c) > 0 && <button className="btn sm" onClick={() => drawOne(c)}>{t('rwDrawOne')}</button>}
                        {d && !started && <button className="btn sm ghost" onClick={() => drawOne(c)}>{t('rwRedraw')}</button>}
                        {d && !started && <button className="btn sm ghost" onClick={() => undo(c)}>{t('rwUndo')}</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="row">
            <button className="btn primary" disabled={!undrawn.length} onClick={drawAll}>{t('rwDrawAll', { n: undrawn.length })}</button>
            <button className="btn" disabled={!drawn.length} onClick={onPrint}>{t('rwPrint')}</button>
          </div>
        </section>
      )}
      {drawn.map(c => <DrawnCategory key={c.id} t={t} s={s} c={c} send={send} />)}
    </div>
  );
}

function DrawnCategory({ t, s, c, send }: { t: T; s: State; c: Category; send: (...a: Action[]) => Promise<boolean> }) {
  const d = s.random[c.id];
  const limit = randomLimit(c, s.settings.weighTolerance);
  return (
    <section className="subcard">
      <div className="row"><b className="grow">{c.name}</b><span className="small muted">{t('rwLimitText', { up: c.weightUpTo ?? 0, limit })} · {t('rwDrawnOf', { n: d.picked.length, of: d.pool.length, at: hhmm(d.at) })}</span></div>
      {d.picked.map(id => <DrawnRow key={id} t={t} s={s} entryId={id} limit={limit} send={send} />)}
    </section>
  );
}

function DrawnRow({ t, s, entryId, limit, send }: { t: T; s: State; entryId: string; limit: number; send: (...a: Action[]) => Promise<boolean> }) {
  const { e, name, club } = who(s, entryId);
  const w = s.randomKg[entryId];
  const { status, off } = randomStatus(w, limit);
  const [v, setV] = useState('');
  const kg = readKg(v);
  const save = async () => { if (kg !== null && await send({ t: 'randomWeight', entryId, kg, absent: false, at: nowSec() })) setV(''); };
  const absent = () => confirm(t('rwAbsentConfirm', { name })) && void send({ t: 'randomWeight', entryId, kg: null, absent: true, at: nowSec() });
  const clear = () => confirm(t('rwClearConfirm', { name })) && void send({ t: 'randomWeight', entryId, kg: null, absent: false, at: nowSec() });
  const failed = status === 'over' || status === 'absent';
  const out = !!e?.withdrawn;
  const dq = () => {
    if (!e) return;
    if (confirm(t('rwDqConfirm', { name }))) void send({ t: 'withdrawn', entryId: e.id, withdrawn: true });
  };
  return (
    <div className="row rwrow">
      <span className="grow"><b>{name}</b> <span className="small muted">{club}</span></span>
      <span className={`tag ${STATUS_TAG[status]}`}>
        {status === 'todo' ? t('rwTodo') : status === 'absent' ? t('rwAbsent') : status === 'over' ? t('rwOver', { kg: w!.kg!, off }) : t('rwOk', { kg: w!.kg! })}
      </span>
      {w && <span className="small muted">{hhmm(w.at)}</span>}
      {status === 'todo' ? (
        <>
          <input className="field narrow" inputMode="decimal" placeholder="kg" value={v} aria-label={t('rwKg', { name })}
            onChange={e2 => setV(e2.target.value)} onKeyDown={e2 => e2.key === 'Enter' && void save()} />
          <button className="btn sm" disabled={kg === null} onClick={() => void save()}>{t('rwSave')}</button>
          <button className="btn sm ghost" onClick={absent}>{t('rwMarkAbsent')}</button>
        </>
      ) : <button className="btn sm ghost" onClick={clear}>{t('rwClear')}</button>}
      {failed && (out ? <span className="tag off">{t('rwDqDone')}</span> : <button className="btn sm" onClick={dq}>{t('rwDq')}</button>)}
    </div>
  );
}

/** The list to put up and to weigh from: each category's drawn contestants, with room to write. */
export function RandomSheet({ t, s, day }: { t: T; s: State; day: Day }) {
  const cats = randomCategories(s, day.id).filter(c => s.random[c.id]);
  const n = s.days.findIndex(d => d.id === day.id) + 1;
  return (
    <div className="printroot">
      <section className="sheet flow rwsheet">
        <div className="row"><span className="grow">{s.settings.name || t('untitled')}</span><span>{s.days.length > 1 ? t('day', { n }) : ''} {day.date}</span></div>
        <h2>{t('rwSheetTitle')}</h2>
        <p className="small">{t('rwSheetNote')}</p>
        <table className="rwprinttable">
          <thead><tr><th>{t('rwCat')}</th><th>{t('rwLimitShort')}</th><th>{t('rwName')}</th><th>{t('rwClub')}</th><th>{t('rwKgHead')}</th><th>{t('rwResultHead')}</th><th>{t('rwSignHead')}</th></tr></thead>
          <tbody>
            {cats.flatMap(c => {
              const d = s.random[c.id];
              const limit = randomLimit(c, s.settings.weighTolerance);
              return d.picked.map((id, i) => {
                const x = who(s, id);
                const w = s.randomKg[id];
                const st = randomStatus(w, limit).status;
                return (
                  <tr key={id} className={i === 0 ? 'first' : ''}>
                    {i === 0 && <td rowSpan={d.picked.length}>{c.name}<div className="small">{t('rwDrawnOf', { n: d.picked.length, of: d.pool.length, at: hhmm(d.at) })}</div></td>}
                    {i === 0 && <td rowSpan={d.picked.length} className="nowrap">{limit} kg</td>}
                    <td>{x.name}</td>
                    <td>{x.club}</td>
                    <td>{w?.kg !== undefined ? `${w.kg} kg` : ''}</td>
                    <td>{st === 'todo' ? '' : st === 'ok' ? t('rwOkShort') : st === 'over' ? t('rwOverShort') : t('rwAbsentShort')}</td>
                    <td />
                  </tr>
                );
              });
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
