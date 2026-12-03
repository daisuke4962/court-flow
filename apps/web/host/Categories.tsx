import { Fragment, useMemo, useState } from 'react';
import {
  ageBaseDate, ageOn, autoAssign, GRADES, widen, entryName, mergeTarget, place, rankLabel,
  type Action, type Athlete, type Category, type Entry, type EventKind, type Misfit, type StateReply,
} from '@court-flow/shared';
import type { Key, T } from '../src/i18n.ts';
import { failText } from '../src/api.ts';
import { CategoryDialog } from './CategoryDialog.tsx';
import { SeriesDialog } from './SeriesDialog.tsx';
import { ImportCategories } from './ImportCategories.tsx';

const MISFIT: Record<Misfit, Key> = {
  sex: 'mSex', noSex: 'mNoSex', age: 'mAge', noBirth: 'mNoBirth', grade: 'mGrade', noGrade: 'mNoGrade', weight: 'mWeight', noWeight: 'mNoWeight', rank: 'mRank',
};

export const FORMAT: Record<Category['format'], Key> = { bracket: 'bracket', roundRobin: 'roundRobin', score: 'scoreRank' };

export const today = () => new Date().toISOString().slice(0, 10);

/** One line saying who may enter a category. */
export function conditionText(c: Category, t: T): string {
  const parts: string[] = [];
  if (c.sex !== 'X') parts.push(t(c.sex === 'M' ? 'sexM' : 'sexF'));
  if (c.ageMin !== null || c.ageMax !== null) parts.push(t('ageRange', { a: `${c.ageMin ?? ''}〜${c.ageMax ?? ''}` }));
  if (c.grades.length) parts.push(gradeText(c.grades));
  if (c.event === 'K') {
    if (c.weightOver !== null && c.weightUpTo !== null) parts.push(t('weightBand', { o: c.weightOver, w: c.weightUpTo }));
    else if (c.weightUpTo !== null) parts.push(t('weightUpTo', { w: c.weightUpTo }));
    else if (c.weightOver !== null) parts.push(t('weightOver', { w: c.weightOver }));
  }
  if (c.rankMin !== null || c.rankMax !== null) parts.push(`${c.rankMin !== null ? rankLabel(c.rankMin) : ''}〜${c.rankMax !== null ? rankLabel(c.rankMax) : ''}`);
  return parts.length ? parts.join(' · ') : t('anyone');
}

/** School years as short as they can be: runs of three or more read 小1〜小6. */
function gradeText(gs: string[]): string {
  const idx = gs.map(g => (GRADES as readonly string[]).indexOf(g)).sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < idx.length;) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1] === idx[j] + 1) j++;
    out.push(j - i >= 2 ? `${GRADES[idx[i]]}〜${GRADES[idx[j]]}` : idx.slice(i, j + 1).map(n => GRADES[n]).join('・'));
    i = j + 1;
  }
  return out.join('・');
}

type Dialog = { kind: 'category'; category: Category | null; event: EventKind } | { kind: 'series' } | { kind: 'import' } | null;

export function CategoriesPage({ t, reply, act }: { t: T; reply: StateReply; act: (...a: Action[]) => Promise<void> }) {
  const s = reply.state;
  const [dialog, setDialog] = useState<Dialog>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const on = ageBaseDate(s.settings, s.days, today());
  const athletes = useMemo(() => new Map(s.athletes.map(a => [a.id, a])), [s.athletes]);
  const members = useMemo(() => {
    const m = new Map<string, Entry[]>();
    for (const e of s.entries) { const c = s.assigned[e.id]; if (c) m.set(c, [...(m.get(c) ?? []), e]); }
    return m;
  }, [s.entries, s.assigned]);
  const unassigned = s.entries.filter(e => !s.assigned[e.id]);
  const multiDay = s.days.length > 1;

  const run = async (...a: Action[]) => {
    try { await act(...a); return true; } catch (e) { setNote({ kind: 'err', text: failText(e, t) }); return false; }
  };

  const sortAuto = async () => {
    const adds = autoAssign(s.entries, s.categories, athletes, on, s.assigned);
    if (!adds.length) { setNote({ kind: 'ok', text: t('autoAssignNone') }); return; }
    if (await run({ t: 'assign', changes: adds })) setNote({ kind: 'ok', text: t('autoAssignDone', { n: adds.length }) });
  };

  const sections: [EventKind, Key][] = s.settings.events === 'K' ? [['K', 'catK']] : s.settings.events === 'P' ? [['P', 'catP']] : [['K', 'catK'], ['P', 'catP']];
  // Categories of an event the tournament no longer holds are still listed, so nothing is hidden.
  for (const ev of ['K', 'P'] as EventKind[]) if (!sections.some(x => x[0] === ev) && s.categories.some(c => c.event === ev)) sections.push([ev, ev === 'K' ? 'catK' : 'catP']);

  return (
    <div className="entries">
      <div className="toolbar">
        <button className="btn primary" onClick={() => setDialog({ kind: 'series' })}>{t('makeSeries')}</button>
        <button className="btn" onClick={() => setDialog({ kind: 'category', category: null, event: sections[0][0] })}>{t('addCategory')}</button>
        <button className="btn" onClick={() => setDialog({ kind: 'import' })}>{t('importCategories')}</button>
        <span className="spacer" />
        <button className="btn" disabled={!s.categories.length} onClick={sortAuto}>{t('autoAssign')}</button>
      </div>
      {note && <div className={`msg ${note.kind}`} onClick={() => setNote(null)}>{note.text}</div>}
      <div className="summary">
        {t('catSummary', { c: s.categories.length, a: s.entries.length - unassigned.length, e: s.entries.length })}
        {unassigned.length > 0 && <span className="warn-text"> · {t('unassignedCount', { n: unassigned.length })}</span>}
      </div>

      {s.categories.length === 0 && <p className="muted">{t('noCategories')}</p>}
      {sections.map(([ev, label]) => {
        const cats = s.categories.filter(c => c.event === ev);
        if (!cats.length) return null;
        return (
          <section key={ev} className="catsec">
            <h2>{t(label)}</h2>
            <div className="tablewrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('colCategory')}</th><th>{t('colConditions')}</th><th>{t('colCount')}</th><th>{t('colFormat')}</th>
                    {multiDay && <th>{t('colDay')}</th>}<th />
                  </tr>
                </thead>
                <tbody>
                  {cats.map(c => {
                    const es = members.get(c.id) ?? [];
                    const active = es.filter(e => !e.withdrawn).length;
                    const target = active === 1 ? mergeTarget(c, s.categories) : null;
                    const idx = s.categories.indexOf(c);
                    const canRoundRobin = c.format === 'bracket' && active >= 3 && active <= 5;
                    const u = t(c.type === 'single' ? 'unitPerson' : 'unitGroup');
                    return (
                      <Fragment key={c.id}>
                        <tr className="click" onClick={() => setOpen(open === c.id ? null : c.id)}>
                          <td><b>{c.name}</b>{c.type !== 'single' && <span className="tag">{t(c.type === 'pair' ? 'pairTag' : 'teamTag')}</span>}</td>
                          <td className="small">{conditionText(c, t)}</td>
                          <td className="num">
                            {active}{es.length > active && <span className="muted small"> (+{es.length - active})</span>}
                            <div className="small">
                              {active === 0 && <span className="muted">{t('hintEmpty')}</span>}
                              {active === 1 && <span className="warn-text">{t('hintOne', { u })}</span>}
                              {active === 2 && c.format !== 'score' && <span className="muted">{t('hintTwo', { u })}</span>}
                              {canRoundRobin && <span className="muted">{t('hintRoundRobin', { n: active, u })}</span>}
                            </div>
                          </td>
                          <td className="nw">{t(FORMAT[c.format])}</td>
                          {multiDay && <td className="nw">{t('day', { n: Math.max(1, s.days.findIndex(d => d.id === c.dayId) + 1) })}</td>}
                          <td className="actions" onClick={e => e.stopPropagation()}>
                            {target && (
                              <button className="btn sm" onClick={() => {
                                // The target widens to take both; the merge says so before it happens.
                                const wide = widen(target, c, s.categories);
                                if (confirm(t('mergeConfirm', { from: c.name, into: target.name, name: wide.name, cond: conditionText(wide, t) }))) {
                                  run({ t: 'merge', from: c.id, into: target.id, category: wide });
                                }
                              }}>{t('mergeInto', { name: target.name })}</button>
                            )}
                            {canRoundRobin && (
                              <button className="btn sm" onClick={() => run({ t: 'category', category: { ...c, format: 'roundRobin' } })}>{t('makeRoundRobin')}</button>
                            )}
                            <button className="btn sm" title={t('moveUp')} disabled={idx === 0} onClick={() => run({ t: 'categoryMoved', id: c.id, to: idx - 1 })}>↑</button>
                            <button className="btn sm" title={t('moveDown')} disabled={idx === s.categories.length - 1} onClick={() => run({ t: 'categoryMoved', id: c.id, to: idx + 1 })}>↓</button>
                            <button className="btn sm" onClick={() => setDialog({ kind: 'category', category: c, event: c.event })}>{t('edit')}</button>
                          </td>
                        </tr>
                        {open === c.id && (
                          <tr className="sub">
                            <td colSpan={multiDay ? 6 : 5}>
                              <Members t={t} entries={es} athletes={athletes} on={on} cats={s.categories.filter(o => o.event === c.event && o.type === c.type && o.id !== c.id)}
                                onMove={(eid, cid) => run({ t: 'assign', changes: [[eid, cid]] })} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}

      <h2 className="h2gap">{t('unassigned')}</h2>
      {unassigned.length === 0 ? <p className="muted">{s.entries.length ? t('noUnassigned') : ''}</p> : (
        <div className="tablewrap">
          <table className="table">
            <thead><tr><th>{t('colName')}</th><th>{t('colK')}/{t('colP')}</th><th>{t('colClub')}</th><th /><th /></tr></thead>
            <tbody>
              {unassigned.map(e => {
                const p = place(e, s.categories, athletes, on);
                const opts = s.categories.filter(c => c.event === e.event && c.type === e.type);
                const name = (id: string) => s.categories.find(c => c.id === id)?.name ?? '?';
                const nearest = p.kind === 'none' && p.nearest ? t('rNearest', { name: name(p.nearest.categoryId), why: t(MISFIT[p.nearest.misfit]) }) : '';
                const reason = !opts.length ? t('noCatYet')
                  : e.categoryHint && p.kind === 'none' ? [t('rNamed', { name: e.categoryHint }), nearest].filter(Boolean).join(' — ')
                  : p.kind === 'several' ? t('rSeveral', { names: p.categoryIds.map(name).join('、') })
                  : nearest ? `${t('rNone')} — ${nearest}`
                  : t('rNone');
                return (
                  <tr key={e.id} className={e.withdrawn ? 'dim' : ''}>
                    <td><b className={e.withdrawn ? 'off' : ''}>{entryName(e, athletes)}</b> <Facts athletes={athletes} e={e} on={on} t={t} /></td>
                    <td>{e.event === 'K' ? t('colK') : t('colP')}{e.type !== 'single' && <span className="tag">{t(e.type === 'pair' ? 'pairTag' : 'teamTag')}</span>}</td>
                    <td>{e.type === 'single' ? athletes.get(e.athleteIds[0])?.club : ''}</td>
                    <td className="small warn-text">{reason}</td>
                    <td>
                      {opts.length > 0 && (
                        <select className="field" value="" onChange={x => x.target.value && run({ t: 'assign', changes: [[e.id, x.target.value]] })}>
                          <option value="">{t('chooseCategory')}</option>
                          {/* the likely ones first */}
                          {[...(p.kind === 'several' ? p.categoryIds : p.kind === 'none' && p.nearest ? [p.nearest.categoryId] : []),
                            ...opts.map(c => c.id)].filter((v, i, a) => a.indexOf(v) === i).map(id => <option key={id} value={id}>{name(id)}</option>)}
                        </select>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {dialog?.kind === 'category' && (
        <CategoryDialog t={t} state={s} category={dialog.category} event={dialog.event} hasEntries={!!dialog.category && (members.get(dialog.category.id)?.length ?? 0) > 0}
          act={act} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'series' && <SeriesDialog t={t} state={s} act={act} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'import' && <ImportCategories t={t} state={s} act={act} onClose={() => setDialog(null)} />}
    </div>
  );
}

/** The facts a category decides on, in small print: sex, age, grade, weight, rank. */
function Facts({ athletes, e, on, t }: { athletes: Map<string, Athlete>; e: Entry; on: string; t: T }) {
  if (e.type !== 'single') return null;
  const a = athletes.get(e.athleteIds[0]);
  if (!a) return null;
  const age = ageOn(a.birth, on);
  const bits = [a.sex === 'M' ? t('sexM') : a.sex === 'F' ? t('sexF') : '', age !== null ? `${age}` : '', a.grade,
    e.event === 'K' && a.weight !== null ? t('kg', { n: a.weight }) : '', a.rank].filter(Boolean);
  return <span className="muted small">{bits.join(' · ')}{e.categoryHint && ` · 「${e.categoryHint}」`}</span>;
}

function Members({ t, entries, athletes, on, cats, onMove }: {
  t: T; entries: Entry[]; athletes: Map<string, Athlete>; on: string; cats: Category[]; onMove: (eid: string, cid: string | null) => void;
}) {
  if (!entries.length) return <p className="muted small">{t('hintEmpty')}</p>;
  return (
    <ul className="members">
      {entries.map(e => (
        <li key={e.id}>
          <b className={e.withdrawn ? 'off' : ''}>{entryName(e, athletes)}</b>
          <span className="muted small">{e.type === 'single' ? athletes.get(e.athleteIds[0])?.club : e.athleteIds.map(id => athletes.get(id)?.name).join('・')}</span>
          <Facts athletes={athletes} e={e} on={on} t={t} />
          {e.withdrawn && <span className="tag off">{t('withdrawnTag')}</span>}
          <span className="spacer" />
          {cats.length > 0 && (
            <select className="field narrow" value="" onChange={x => x.target.value && onMove(e.id, x.target.value)}>
              <option value="">{t('moveTo')}</option>
              {cats.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          <button className="btn sm" onClick={() => onMove(e.id, null)}>{t('takeOut')}</button>
        </li>
      ))}
    </ul>
  );
}
