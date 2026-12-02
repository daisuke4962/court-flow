import { useMemo, useState } from 'react';
import {
  ageOn, checkEntry, duplicateGroups, entryName, TEAM_MAX, TEAM_MIN,
  type Action, type Athlete, type Entry, type State, type StateReply,
} from '@court-flow/shared';
import type { T } from '../src/i18n.ts';
import { AthleteDialog } from './AthleteDialog.tsx';
import { GroupDialog } from './GroupDialog.tsx';
import { ImportWizard } from './ImportWizard.tsx';

/** The date ages are counted on: the first day (or today), or the 31st of December of that year. */
export function ageDate(s: State): string {
  const first = s.days.find(d => d.date)?.date || new Date().toISOString().slice(0, 10);
  return s.settings.ageBase === 'yearEnd' ? `${first.slice(0, 4)}-12-31` : first;
}

type Dialog =
  | { kind: 'athlete'; athlete: Athlete | null }
  | { kind: 'group'; entry: Entry | null }
  | { kind: 'import' }
  | null;

export function EntriesPage({ t, reply, act }: { t: T; reply: StateReply; act: (...a: Action[]) => Promise<void> }) {
  const s = reply.state;
  const [q, setQ] = useState('');
  const [club, setClub] = useState('');
  const [onlyWarn, setOnlyWarn] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [note, setNote] = useState('');

  const byId = useMemo(() => new Map(s.athletes.map(a => [a.id, a])), [s.athletes]);
  const order = useMemo(() => new Map(s.athletes.map((a, i) => [a.id, i + 1])), [s.athletes]);
  const dups = useMemo(() => new Set(duplicateGroups(s.athletes).flat()), [s.athletes]);
  const entriesOf = useMemo(() => {
    const m = new Map<string, Entry[]>();
    for (const e of s.entries) for (const id of e.athleteIds) m.set(id, [...(m.get(id) ?? []), e]);
    return m;
  }, [s.entries]);
  const clubs = useMemo(() => [...new Set(s.athletes.map(a => a.club).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ja')), [s.athletes]);
  const on = ageDate(s);

  const shown = useMemo(() => {
    const needle = q.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
    return s.athletes.filter(a => {
      if (club && a.club !== club) return false;
      if (onlyWarn && !dups.has(a.id)) return false;
      if (!needle) return true;
      return [a.name, a.kana, a.club].some(v => v.normalize('NFKC').toLowerCase().replace(/\s+/g, '').includes(needle));
    });
  }, [s.athletes, q, club, onlyWarn, dups]);

  const count = (f: (e: Entry) => boolean) => s.entries.filter(e => !e.withdrawn && f(e)).length;
  const groups = s.entries.filter(e => e.type !== 'single');

  return (
    <div className="entries">
      <div className="toolbar">
        <button className="btn primary" onClick={() => setDialog({ kind: 'import' })}>{t('importFile')}</button>
        <button className="btn" onClick={() => setDialog({ kind: 'athlete', athlete: null })}>{t('addAthlete')}</button>
        <button className="btn" onClick={() => setDialog({ kind: 'group', entry: null })}>{t('addGroup')}</button>
      </div>
      {note && <div className="msg ok" onClick={() => setNote('')}>{note}</div>}
      <div className="summary">
        <span>{t('summary', {
          a: s.athletes.length, k: count(e => e.event === 'K'), p: count(e => e.event === 'P' && e.type === 'single'),
          pair: count(e => e.type === 'pair'), team: count(e => e.type === 'team'),
        })}</span>
        {s.entries.some(e => e.withdrawn) && <span className="muted"> · {t('withdrawnCount', { n: s.entries.filter(e => e.withdrawn).length })}</span>}
        {dups.size > 0 && <span className="warn-text"> · {t('dupCount', { n: dups.size })}</span>}
      </div>
      <div className="filters">
        <input className="field" placeholder={t('search')} value={q} onChange={e => setQ(e.target.value)} />
        <select className="field" value={club} onChange={e => setClub(e.target.value)}>
          <option value="">{t('allClubs')}</option>
          {clubs.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <label className="check"><input type="checkbox" checked={onlyWarn} onChange={e => setOnlyWarn(e.target.checked)} /> {t('onlyWarnings')}</label>
      </div>

      {s.athletes.length === 0 ? <p className="muted">{t('noAthletes')}</p> : (
        <div className="tablewrap">
          <table className="table">
            <thead>
              <tr>
                <th>#</th><th>{t('colName')}</th><th>{t('colSex')}</th><th>{t('colBirth')}</th><th>{t('colAge')}</th>
                <th>{t('colGrade')}</th><th>{t('colClub')}</th><th>{t('colWeight')}</th><th>{t('colRank')}</th>
                <th>{t('colK')}</th><th>{t('colP')}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(a => {
                const es = entriesOf.get(a.id) ?? [];
                const k = es.find(e => e.event === 'K');
                const p = es.find(e => e.event === 'P' && e.type === 'single');
                const g = es.filter(e => e.type !== 'single');
                return (
                  <tr key={a.id} onClick={() => setDialog({ kind: 'athlete', athlete: a })} className="click">
                    <td className="num muted">{order.get(a.id)}</td>
                    <td>
                      <div className="nm">{a.name}{dups.has(a.id) && <span className="warn-dot" title={t('dupWarn')}>!</span>}</div>
                      {a.kana && <div className="muted small">{a.kana}</div>}
                    </td>
                    <td>{a.sex === 'M' ? t('sexM') : a.sex === 'F' ? t('sexF') : t('sexNone')}</td>
                    <td className="num">{a.birth}</td>
                    <td className="num">{ageOn(a.birth, on) ?? ''}</td>
                    <td>{a.grade}</td>
                    <td>{a.club}</td>
                    <td className="num">{a.weight !== null ? t('kg', { n: a.weight }) : ''}</td>
                    <td>{a.rank}</td>
                    <td><EntryCell t={t} e={k} /></td>
                    <td>
                      <EntryCell t={t} e={p} />
                      {g.map(e => <span key={e.id} className={`tag${e.withdrawn ? ' off' : ''}`}>{t(e.type === 'pair' ? 'pairTag' : 'teamTag')}</span>)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {shown.length !== s.athletes.length && <p className="muted small">{t('showing', { n: shown.length })}</p>}
        </div>
      )}

      <h2 className="h2gap">{t('groups')}</h2>
      {groups.length === 0 ? <p className="muted">{t('noGroups')}</p> : (
        <ul className="grouplist">
          {groups.map(e => {
            const bad = checkEntry(e, byId, s.entries).includes('members');
            return (
              <li key={e.id} className={e.withdrawn ? 'off' : ''}>
                <span className="tag">{t(e.type === 'pair' ? 'pairTag' : 'teamTag')}</span>
                <b>{entryName(e, byId)}</b>
                {e.label && <span className="muted">{e.athleteIds.map(id => byId.get(id)?.name ?? '?').join('・')}</span>}
                {e.categoryHint && <span className="muted small">{e.categoryHint}</span>}
                {e.withdrawn && <span className="tag off">{t('withdrawnTag')}</span>}
                {bad && <span className="warn-text small">{t('badMembers', { min: TEAM_MIN, max: TEAM_MAX })}</span>}
                <span className="spacer" />
                <button className="btn sm" onClick={() => setDialog({ kind: 'group', entry: e })}>{t('edit')}</button>
              </li>
            );
          })}
        </ul>
      )}

      {dialog?.kind === 'athlete' && (
        <AthleteDialog t={t} state={s} athlete={dialog.athlete} act={act} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'group' && (
        <GroupDialog t={t} state={s} entry={dialog.entry} act={act} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'import' && (
        <ImportWizard t={t} state={s} act={act} onClose={(n) => { setDialog(null); if (n !== undefined) setNote(t('imported', { n })); }} />
      )}
    </div>
  );
}

function EntryCell({ t, e }: { t: T; e: Entry | undefined }) {
  if (!e) return null;
  return (
    <span className={e.withdrawn ? 'off' : ''}>
      {e.withdrawn ? t('withdrawnTag') : t('yes')}
      {e.categoryHint && <span className="muted small"> {e.categoryHint}</span>}
    </span>
  );
}
