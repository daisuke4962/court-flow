import { useMemo, useState } from 'react';
import {
  clubClashes, clubsOf, entryName, hasResults, makeDraw, roundRobinRounds, roundsOf, unplaced,
  type Action, type Athlete, type Category, type Draw, type Entry, type EventKind, type StateReply,
} from '@court-flow/shared';
import type { Key, T } from '../src/i18n.ts';
import { failText } from '../src/api.ts';
import { conditionText, FORMAT } from './Categories.tsx';

const rand = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

type Status = 'none' | 'drawn' | 'locked';
const STATUS: Record<Status, Key> = { none: 'stNone', drawn: 'stDrawn', locked: 'stLocked' };

/** What can be picked in a draw: a place in it, or an entry not yet placed. */
type Pick = { kind: 'slot'; index: number } | { kind: 'entry'; id: string } | null;

export function DrawPage({ t, reply, act }: { t: T; reply: StateReply; act: (...a: Action[]) => Promise<void> }) {
  const s = reply.state;
  const [sel, setSel] = useState<string | null>(s.categories[0]?.id ?? null);
  const [note, setNote] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const athletes = useMemo(() => new Map(s.athletes.map(a => [a.id, a])), [s.athletes]);
  const members = useMemo(() => {
    const m = new Map<string, Entry[]>();
    for (const e of s.entries) { const c = s.assigned[e.id]; if (c) m.set(c, [...(m.get(c) ?? []), e]); }
    return m;
  }, [s.entries, s.assigned]);

  const run = async (...a: Action[]) => {
    try { await act(...a); return true; } catch (e) { setNote({ kind: 'err', text: failText(e, t) }); return false; }
  };
  const status = (c: Category): Status => (s.draws[c.id] ? (s.draws[c.id].locked ? 'locked' : 'drawn') : 'none');
  const active = (c: Category) => (members.get(c.id) ?? []).filter(e => !e.withdrawn).length;
  const drawFor = (c: Category) => makeDraw(c, members.get(c.id) ?? [], c.format === 'bracket' ? s.seeds[c.id] ?? [] : [], athletes, rand);

  const drawAll = async () => {
    const todo = s.categories.filter(c => !s.draws[c.id]);
    const ok = todo.filter(c => active(c) >= 2);
    if (!ok.length) { setNote({ kind: 'ok', text: t('drawAllNone') }); return; }
    if (await run(...ok.map(c => ({ t: 'draw' as const, categoryId: c.id, draw: drawFor(c) })))) {
      setNote({ kind: 'ok', text: t('drawAllDone', { n: ok.length }) + (todo.length > ok.length ? ` ${t('drawAllSkipped', { n: todo.length - ok.length })}` : '') });
    }
  };
  const lockAll = async () => {
    const todo = s.categories.filter(c => status(c) === 'drawn');
    if (!todo.length) return;
    if (await run(...todo.map(c => ({ t: 'drawLocked' as const, categoryId: c.id, locked: true })))) setNote({ kind: 'ok', text: t('lockAllDone', { n: todo.length }) });
  };

  const counts = { c: s.categories.length, d: s.categories.filter(c => s.draws[c.id]).length, l: s.categories.filter(c => s.draws[c.id]?.locked).length };
  const cur = s.categories.find(c => c.id === sel) ?? null;
  const groups: [EventKind, Key][] = [['K', 'catK'], ['P', 'catP']];

  return (
    <div className="entries">
      <div className="toolbar">
        <button className="btn primary" disabled={!s.categories.length} onClick={drawAll}>{t('drawAll')}</button>
        <button className="btn" disabled={!s.categories.some(c => status(c) === 'drawn')} onClick={lockAll}>{t('lockAll')}</button>
      </div>
      {note && <div className={`msg ${note.kind}`} onClick={() => setNote(null)}>{note.text}</div>}
      <div className="summary">{t('drawSummary', counts)}</div>
      {!s.categories.length ? <p className="muted">{t('noCategoriesYet')}</p> : (
        <div className="drawlayout">
          <nav className="catlist">
            {groups.map(([ev, label]) => {
              const cats = s.categories.filter(c => c.event === ev);
              if (!cats.length) return null;
              return (
                <div key={ev}>
                  <h3>{t(label)}</h3>
                  {cats.map(c => {
                    const st = status(c);
                    const d = s.draws[c.id];
                    const warn = d && (unplaced(d, (members.get(c.id) ?? []).filter(e => !e.withdrawn).map(e => e.id)).length > 0);
                    return (
                      <button key={c.id} className={`catitem${sel === c.id ? ' on' : ''}`} onClick={() => setSel(c.id)}>
                        <span className="cname">{c.name}</span>
                        <span className="muted small">{active(c)}</span>
                        {warn && <span className="warn-text">!</span>}
                        <span className={`tag st-${st}`}>{t(STATUS[st])}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </nav>
          <section className="drawpane">
            {cur ? <CategoryDraw key={cur.id} t={t} c={cur} entries={members.get(cur.id) ?? []} athletes={athletes}
              draw={s.draws[cur.id] ?? null} seeds={s.seeds[cur.id] ?? []} thirdPlace={s.settings.thirdPlace}
              run={run} redraw={() => drawFor(cur)} fixed={hasResults(s, cur.id)} /> : <p className="muted">{t('pickCategory')}</p>}
          </section>
        </div>
      )}
    </div>
  );
}

function CategoryDraw({ t, c, entries, athletes, draw, seeds, thirdPlace, run, redraw, fixed }: {
  t: T; c: Category; entries: Entry[]; athletes: Map<string, Athlete>; draw: Draw | null; seeds: string[]; thirdPlace: boolean;
  run: (...a: Action[]) => Promise<boolean>; redraw: () => Draw; fixed: boolean;
}) {
  const [pick, setPick] = useState<Pick>(null);
  const byId = new Map(entries.map(e => [e.id, e]));
  const activeIds = entries.filter(e => !e.withdrawn).map(e => e.id);
  const left = draw ? unplaced(draw, activeIds) : [];
  const clubs = useMemo(() => new Map(entries.map(e => [e.id, clubsOf(e, athletes)])), [entries, athletes]);
  const clash = new Set(draw && draw.format === 'bracket' ? clubClashes(draw.slots, clubs) : []);

  const doDraw = async () => {
    if (draw && !confirm(t('redrawConfirm', { name: c.name }))) return;
    setPick(null);
    await run({ t: 'draw', categoryId: c.id, draw: redraw() });
  };
  const setSlots = (slots: (string | null)[]) => draw && run({ t: 'draw', categoryId: c.id, draw: { ...draw, slots } });

  // Two picks in a row: two places swap, or an entry goes into a place (whoever was there is taken out).
  const choose = async (p: Pick) => {
    if (!draw || !p) return;
    if (!pick) { setPick(p); return; }
    const slots = [...draw.slots];
    if (pick.kind === 'slot' && p.kind === 'slot' && pick.index !== p.index) {
      [slots[pick.index], slots[p.index]] = [slots[p.index], slots[pick.index]];
    } else if (pick.kind === 'entry' && p.kind === 'slot') {
      slots[p.index] = pick.id;
    } else if (pick.kind === 'slot' && p.kind === 'entry') {
      slots[pick.index] = p.id;
    } else { setPick(p.kind === pick.kind && JSON.stringify(p) === JSON.stringify(pick) ? null : p); return; }
    setPick(null);
    // A round robin or an order has no empty places: the one taken out leaves the list.
    await setSlots(draw.format === 'bracket' ? slots : slots.filter((x, i) => x !== null && slots.indexOf(x) === i));
  };
  const addToOrder = async (id: string) => { if (draw) { setPick(null); await setSlots([...draw.slots, id]); } };

  const name = (id: string) => { const e = byId.get(id); return e ? entryName(e, athletes) : '?'; };
  const club = (id: string) => clubs.get(id)?.join('・') ?? '';
  const seedNo = (id: string) => seeds.indexOf(id) + 1;
  const st: Status = draw ? (draw.locked ? 'locked' : 'drawn') : 'none';

  return (
    <div className="drawdetail">
      <div className="row">
        <h2 className="grow">{c.name} <span className={`tag st-${st}`}>{t(STATUS[st])}</span></h2>
      </div>
      <p className="muted small">{conditionText(c, t)} · {t(FORMAT[c.format])} · {t('entriesN', { n: activeIds.length })}</p>
      <div className="row">
        <button className="btn primary" disabled={activeIds.length < 2 || draw?.locked} onClick={doDraw}>{t(draw ? 'redraw' : 'doDraw')}</button>
        {draw && !draw.locked && <button className="btn" onClick={() => run({ t: 'drawLocked', categoryId: c.id, locked: true })}>{t('lock')}</button>}
        {draw?.locked && !fixed && <button className="btn ghost" onClick={() => confirm(t('unlockConfirm', { name: c.name })) && run({ t: 'drawLocked', categoryId: c.id, locked: false })}>{t('unlock')}</button>}
        {draw && !draw.locked && <button className="btn ghost" onClick={() => confirm(t('removeDrawConfirm', { name: c.name })) && run({ t: 'drawRemoved', categoryId: c.id })}>{t('removeDraw')}</button>}
      </div>
      {activeIds.length < 2 && <p className="help">{t('tooFew')}</p>}
      {draw?.locked && <p className="help">{t(fixed ? 'drawHasResults' : 'lockedNote')}</p>}

      {c.format === 'bracket' && <Seeds t={t} c={c} entries={entries.filter(e => !e.withdrawn)} seeds={seeds} drawn={!!draw} name={name} run={run} />}

      {draw && left.length > 0 && (
        <div className="subcard warnbox">
          <b>{t('unplacedTitle')}</b>
          <span className="help">{t(draw.format === 'bracket' ? 'unplacedHelp' : 'unplacedHelpOrder')}</span>
          <div className="chips">
            {left.map(id => (
              <button key={id} className={`chipbtn${pick?.kind === 'entry' && pick.id === id ? ' on' : ''}`}
                onClick={() => (draw.format === 'bracket' ? choose({ kind: 'entry', id }) : addToOrder(id))}>{name(id)}</button>
            ))}
          </div>
        </div>
      )}

      {draw && <p className="help">{t('swapHelp')}{draw.format === 'bracket' && ` ${t('clubsApartNote')}`}</p>}
      {draw && clash.size > 0 && <p className="warn-text small">{t('clashWarn', { n: clash.size / 2 })}</p>}
      {draw && draw.format === 'bracket' && (
        <Bracket t={t} slots={draw.slots} name={name} club={club} seedNo={seedNo} withdrawn={id => !!byId.get(id)?.withdrawn}
          clash={clash} picked={pick?.kind === 'slot' ? pick.index : null} onPick={i => choose({ kind: 'slot', index: i })} />
      )}
      {draw && draw.format === 'bracket' && <p className="muted small">{t(thirdPlace ? 'thirdPlaceNote' : 'twoBronze')}</p>}
      {draw && draw.format !== 'bracket' && (
        <Order t={t} draw={draw} name={name} club={club} withdrawn={id => !!byId.get(id)?.withdrawn}
          picked={pick?.kind === 'slot' ? pick.index : null} onPick={i => choose({ kind: 'slot', index: i })} />
      )}
    </div>
  );
}

function Seeds({ t, c, entries, seeds, drawn, name, run }: {
  t: T; c: Category; entries: Entry[]; seeds: string[]; drawn: boolean; name: (id: string) => string; run: (...a: Action[]) => Promise<boolean>;
}) {
  const set = (ids: string[]) => run({ t: 'seeds', categoryId: c.id, entryIds: ids });
  const rest = entries.filter(e => !seeds.includes(e.id));
  return (
    <div className="subcard">
      <b>{t('seedsTitle')}</b>
      <span className="help">{t('seedsHelp')}</span>
      {seeds.length === 0 ? <span className="muted small">{t('noSeeds')}</span> : (
        <ol className="seedlist">
          {seeds.map((id, i) => (
            <li key={id}>
              <span className="seedno">{i + 1}</span>{name(id)}
              <span className="spacer" />
              <button className="btn sm" title={t('moveUp')} disabled={i === 0} onClick={() => { const x = [...seeds]; [x[i - 1], x[i]] = [x[i], x[i - 1]]; set(x); }}>↑</button>
              <button className="btn sm" onClick={() => set(seeds.filter(x => x !== id))}>{t('takeOut')}</button>
            </li>
          ))}
        </ol>
      )}
      {rest.length > 0 && (
        <select className="field" value="" onChange={e => e.target.value && set([...seeds, e.target.value])}>
          <option value="">{t('addSeed')}</option>
          {rest.map(e => <option key={e.id} value={e.id}>{name(e.id)}</option>)}
        </select>
      )}
      {drawn && <span className="help">{t('seedsAfter')}</span>}
    </div>
  );
}

const roundName = (t: T, r: number, R: number) =>
  r === R ? t('final') : r === R - 1 ? t('semi') : r === R - 2 ? t('quarter') : t('round', { n: r });

/** The bracket drawn as columns, one per round. Later rounds are empty but for entries a bye sends on. */
function Bracket({ t, slots, name, club, seedNo, withdrawn, clash, picked, onPick }: {
  t: T; slots: (string | null)[]; name: (id: string) => string; club: (id: string) => string; seedNo: (id: string) => number;
  withdrawn: (id: string) => boolean; clash: Set<number>; picked: number | null; onPick: (i: number) => void;
}) {
  const R = roundsOf(slots.length);
  // Round 2: whoever faces a bye goes straight through.
  const second = Array.from({ length: slots.length / 2 }, (_, i) => {
    const a = slots[2 * i], b = slots[2 * i + 1];
    return a && !b ? a : b && !a ? b : null;
  });
  return (
    <div className="bracket">
      <div className="bcol">
        <div className="bhead">{roundName(t, 1, R)}</div>
        {Array.from({ length: slots.length / 2 }, (_, m) => (
          <div key={m} className="bmatch">
            {[2 * m, 2 * m + 1].map(i => {
              const id = slots[i];
              return (
                <button key={i} className={`bslot${id ? '' : ' bye'}${clash.has(i) ? ' clash' : ''}${picked === i ? ' on' : ''}`} onClick={() => onPick(i)}>
                  {id ? <>
                    {seedNo(id) > 0 && <span className="seedno">{seedNo(id)}</span>}
                    <span className={withdrawn(id) ? 'off' : ''}>{name(id)}</span>
                    <span className="muted small">{club(id)}</span>
                  </> : <span className="muted small">{t('bye')}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      {Array.from({ length: R - 1 }, (_, k) => {
        const r = k + 2;
        const n = slots.length / 2 ** r;
        return (
          <div key={r} className="bcol">
            <div className="bhead">{roundName(t, r, R)}</div>
            {Array.from({ length: n }, (_, m) => (
              <div key={m} className="bmatch">
                {[2 * m, 2 * m + 1].map(i => {
                  const id = r === 2 ? second[i] : null;
                  return <div key={i} className="bslot later">{id ? <span>{name(id)}</span> : <span className="muted small">—</span>}</div>;
                })}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** A round robin or a performance order: numbered, with the round-robin bouts by round. */
function Order({ t, draw, name, club, withdrawn, picked, onPick }: {
  t: T; draw: Draw; name: (id: string) => string; club: (id: string) => string; withdrawn: (id: string) => boolean;
  picked: number | null; onPick: (i: number) => void;
}) {
  const ids = draw.slots as string[];
  return (
    <div className="orderwrap">
      <div>
        <h3>{t(draw.format === 'score' ? 'performOrder' : 'rrOrder')}</h3>
        <ol className="orderlist">
          {ids.map((id, i) => (
            <li key={id}>
              <button className={`bslot${picked === i ? ' on' : ''}`} onClick={() => onPick(i)}>
                <span className="seedno plain">{i + 1}</span>
                <span className={withdrawn(id) ? 'off' : ''}>{name(id)}</span>
                <span className="muted small">{club(id)}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
      {draw.format === 'roundRobin' && (
        <div>
          <h3>{t('rrRounds')}</h3>
          <ul className="rrlist">
            {roundRobinRounds(ids.length).map((round, r) => (
              <li key={r}><b>{t('rrRound', { n: r + 1 })}</b> {round.map(([a, b]) => `${a + 1}-${b + 1}`).join('、')}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
