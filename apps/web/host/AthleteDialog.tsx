import { useState } from 'react';
import {
  blankAthlete, checkAthlete, readDate, readNat, readWeight,
  type Action, type Athlete, type Entry, type EventKind, type Sex, type State,
} from '@court-flow/shared';
import { ApiError, failText, newId } from '../src/api.ts';
import type { Key, T } from '../src/i18n.ts';

interface Part { on: boolean; hint: string; withdrawn: boolean; existing: Entry | undefined }

/** Adds or edits one athlete, with their individual kyorugi and poomsae entries. */
export function AthleteDialog({ t, state, athlete, act, onClose }: {
  t: T; state: State; athlete: Athlete | null; act: (...a: Action[]) => Promise<void>; onClose: () => void;
}) {
  const base = athlete ?? blankAthlete(newId());
  const [a, setA] = useState<Athlete>(base);
  const [birth, setBirth] = useState(base.birth);
  const [weight, setWeight] = useState(base.weight === null ? '' : String(base.weight));
  const [natText, setNatText] = useState(base.nat ?? '');
  const part = (ev: EventKind): Part => {
    const existing = state.entries.find(e => e.event === ev && e.type === 'single' && e.athleteIds[0] === base.id);
    return { on: !!existing, hint: existing?.categoryHint ?? '', withdrawn: existing?.withdrawn ?? false, existing };
  };
  const [k, setK] = useState<Part>(() => part('K'));
  const [p, setP] = useState<Part>(() => part('P'));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (patch: Partial<Athlete>) => { setErr(''); setA(x => ({ ...x, ...patch })); };

  const save = async () => {
    const b = readDate(birth);
    const w = readWeight(weight);
    const nat = readNat(natText);
    const next: Athlete = { ...a, name: a.name.trim(), birth: b ?? '', weight: w === null || Number.isNaN(w) ? null : w };
    // The fields stay away from athletes that never had them, so nothing changes for them.
    if (nat || a.nat !== undefined) next.nat = nat ?? '';
    if (!next.region && a.region === undefined) delete next.region;
    const problems = checkAthlete(next);
    if (b === null) problems.push('birth');
    if (w !== null && Number.isNaN(w)) problems.push('weight');
    if (nat === null) problems.push('nat');
    if (problems.length) {
      const key: Record<string, Key> = { name: 'aName', birth: 'aBirth', weight: 'aWeight', length: 'aLength', sex: 'aName', nat: 'aNat' };
      setErr([...new Set(problems)].map(x => t(key[x])).join(' '));
      return;
    }
    const actions: Action[] = [];
    if (JSON.stringify(next) !== JSON.stringify(athlete)) actions.push({ t: 'athlete', athlete: next });
    for (const [ev, x] of [['K', k], ['P', p]] as const) {
      if (x.on && !x.existing) {
        actions.push({ t: 'entry', entry: { id: newId(), event: ev, type: 'single', athleteIds: [next.id], label: '', categoryHint: x.hint.trim(), withdrawn: x.withdrawn } });
      } else if (x.on && x.existing && (x.existing.categoryHint !== x.hint.trim() || x.existing.withdrawn !== x.withdrawn)) {
        actions.push({ t: 'entry', entry: { ...x.existing, categoryHint: x.hint.trim(), withdrawn: x.withdrawn } });
      } else if (!x.on && x.existing) {
        actions.push({ t: 'entryRemoved', id: x.existing.id });
      }
    }
    setBusy(true);
    try {
      await act(...actions);
      onClose();
    } catch (e) {
      const d = e instanceof ApiError ? e.refusal?.detail ?? [] : [];
      setErr(d.includes('twice') ? t('aTwice') : failText(e, t));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!athlete || !confirm(t('removeAthleteConfirm', { name: athlete.name }))) return;
    setBusy(true);
    try { await act({ t: 'athleteRemoved', id: athlete.id }); onClose(); } catch (e) { setErr(failText(e, t)); } finally { setBusy(false); }
  };

  const events = state.settings.events;
  return (
    <div className="modal-back">
      <div className="modal" role="dialog" aria-label={t(athlete ? 'athleteEdit' : 'athleteNew')}>
        <h2>{t(athlete ? 'athleteEdit' : 'athleteNew')}</h2>
        <div className="grid">
          <Text label={t('colName')} value={a.name} onChange={v => set({ name: v })} autoFocus />
          <Text label={t('kana')} value={a.kana} onChange={v => set({ kana: v })} />
          <div className="lbl">
            <span>{t('sex')}</span>
            <select className="field" value={a.sex} onChange={e => set({ sex: e.target.value as Sex })}>
              <option value="">{t('sexNone')}</option>
              <option value="M">{t('sexM')}</option>
              <option value="F">{t('sexF')}</option>
            </select>
          </div>
          <Text label={t('birth')} value={birth} placeholder="2012-04-05" onChange={v => { setErr(''); setBirth(v); }} />
          <Text label={t('grade')} value={a.grade} onChange={v => set({ grade: v })} />
          <Text label={t('club')} value={a.club} onChange={v => set({ club: v })} list="clubs" />
          <Text label={t('nat')} value={natText} placeholder="JPN" onChange={v => { setErr(''); setNatText(v); }} />
          <Text label={t('region')} value={a.region ?? ''} onChange={v => set({ region: v })} />
          <Text label={t('weight')} value={weight} onChange={v => { setErr(''); setWeight(v); }} />
          <Text label={t('rank')} value={a.rank} onChange={v => set({ rank: v })} />
        </div>
        <datalist id="clubs">{[...new Set(state.athletes.map(x => x.club).filter(Boolean))].map(c => <option key={c} value={c} />)}</datalist>
        <Text label={t('note')} value={a.note} onChange={v => set({ note: v })} />
        {events !== 'P' && <EventPart t={t} label={t('enterK')} part={k} onChange={setK} />}
        {events !== 'K' && <EventPart t={t} label={t('enterP')} part={p} onChange={setP} />}
        {err && <div className="msg err">{err}</div>}
        <div className="row">
          {athlete && <button className="btn ghost" disabled={busy} onClick={remove}>{t('removeAthlete')}</button>}
          <span className="spacer" />
          <button className="btn" onClick={onClose}>{t('cancel')}</button>
          <button className="btn primary" disabled={busy} onClick={save}>{t('save')}</button>
        </div>
      </div>
    </div>
  );
}

function EventPart({ t, label, part, onChange }: { t: T; label: string; part: Part; onChange: (p: Part) => void }) {
  return (
    <div className="subcard">
      <label className="check"><input type="checkbox" checked={part.on} onChange={e => onChange({ ...part, on: e.target.checked })} /> {label}</label>
      {part.on && (
        <div className="row nowrap">
          <Text label={t('categoryHint')} value={part.hint} onChange={v => onChange({ ...part, hint: v })} />
          <label className="check"><input type="checkbox" checked={part.withdrawn} onChange={e => onChange({ ...part, withdrawn: e.target.checked })} /> {t('withdrawn')}</label>
        </div>
      )}
    </div>
  );
}

function Text({ label, value, onChange, placeholder, autoFocus, list }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; autoFocus?: boolean; list?: string;
}) {
  return (
    <label className="lbl grow">
      <span>{label}</span>
      <input className="field" value={value} placeholder={placeholder} autoFocus={autoFocus} list={list} maxLength={120} onChange={e => onChange(e.target.value)} />
    </label>
  );
}
