import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  boutSeconds, checkDays, checkSettings, defaultDay, MAX_COURTS, MAX_DAYS, MAX_SECONDS, secondClubs,
  type Action, type Day, type Problem, type Settings, type State, type StateReply,
} from '@court-flow/shared';
import { ApiError } from '../src/api.ts';
import { mss, type Key, type T } from '../src/i18n.ts';

interface Draft { settings: Settings; days: Day[] }
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const range = (lo: number, hi: number, step = 1) => Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, i) => lo + i * step);

const PROBLEM: Record<Problem['code'], Key> = {
  required: 'pRequired', range: 'pRange', format: 'pFormat', order: 'pOrder', duplicate: 'pDuplicate',
};

/**
 * The tournament's settings and days, edited as a draft and saved with one button. While nothing is
 * being edited, the draft follows the server; while something is, a change from another window is
 * pointed out rather than taken over the edits.
 */
import { CarryTimes } from './CarryTimes.tsx';

export function SettingsPage({ t, reply, act, onDirty }: {
  t: T;
  reply: StateReply;
  act: (...a: Action[]) => Promise<void>;
  onDirty: (d: boolean) => void;
}) {
  const server: Draft = useMemo(() => ({ settings: reply.state.settings, days: reply.state.days }), [reply]);
  const [draft, setDraft] = useState<Draft>(server);
  const [baseRev, setBaseRev] = useState(reply.rev);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [carry, setCarry] = useState(false);

  const dirty = !same(draft, server);
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  // Nothing being edited: follow the server.
  useEffect(() => {
    if (!dirty) { setDraft(server); setBaseRev(reply.rev); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server]);

  const problems = useMemo(
    () => [...checkSettings(draft.settings), ...checkDays(draft.days, draft.settings.events)],
    [draft],
  );
  const err = (field: string) => {
    const p = problems.find(x => x.field === field);
    if (!p) return null;
    return t(field.endsWith('poomsaeCourts') ? 'pSplit' : PROBLEM[p.code]);
  };

  const s = draft.settings;
  const setS = (patch: Partial<Settings>) => {
    setMsg(null);
    setDraft(d => {
      const settings = { ...d.settings, ...patch };
      // One event leaves no fixed split to keep.
      const days = settings.events === 'KP' ? d.days : d.days.map(x => ({ ...x, poomsaeCourts: 0 }));
      return { settings, days };
    });
  };
  const setBout = (patch: Partial<Settings['bout']>) => setS({ bout: { ...s.bout, ...patch } });
  const setDay = (i: number, patch: Partial<Day>) => {
    setMsg(null);
    setDraft(d => ({
      ...d,
      days: d.days.map((x, j) => {
        if (j !== i) return x;
        const n = { ...x, ...patch };
        if (n.poomsaeCourts >= n.courts) n.poomsaeCourts = 0;
        return n;
      }),
    }));
  };
  const addDay = () => {
    setMsg(null);
    setDraft(d => {
      const last = d.days[d.days.length - 1];
      const id = `d${Date.now().toString(36)}`;
      return { ...d, days: [...d.days, { ...(last ?? defaultDay()), id, date: '' }] };
    });
  };
  const removeDay = (i: number) => { setMsg(null); setDraft(d => ({ ...d, days: d.days.filter((_, j) => j !== i) })); };

  const save = async () => {
    if (problems.length) { setMsg({ kind: 'err', text: t('fixFirst') }); return; }
    const actions: Action[] = [];
    const daysChanged = !same(draft.days, server.days);
    const settingsChanged = !same(draft.settings, server.settings);
    // The days are checked against the events in force. Turning a split off goes before leaving
    // both events; turning one on goes after returning to both.
    const daysFirst = checkDays(draft.days, server.settings.events).length === 0;
    if (daysChanged && daysFirst) actions.push({ t: 'days', days: draft.days });
    if (settingsChanged) actions.push({ t: 'settings', settings: draft.settings });
    if (daysChanged && !daysFirst) actions.push({ t: 'days', days: draft.days });
    setBusy(true);
    try {
      await act(...actions);
      setMsg({ kind: 'ok', text: t('saved') });
    } catch (e) {
      const code = e instanceof ApiError ? e.reply.error : 'disk';
      setMsg({ kind: 'err', text: code === 'stale' ? t('stale') : code === 'disk' ? t('diskFailed') : t('saveFailed') });
      if (code === 'stale') setDraft(server);
    } finally {
      setBusy(false);
    }
  };

  const remoteChanged = dirty && reply.rev !== baseRev;

  return (
    <div className="settings">
      <div className="savebar">
        {dirty ? <span className="warn-text">{t('unsaved')}</span> : msg?.kind === 'ok' ? <span className="ok-text">{msg.text}</span> : <span />}
        <span className="spacer" />
        <button className="btn" disabled={!dirty || busy} onClick={() => { setDraft(server); setBaseRev(reply.rev); setMsg(null); }}>{t('discard')}</button>
        <button className="btn primary" disabled={!dirty || busy} onClick={save}>{t('save')}</button>
      </div>
      {remoteChanged && <div className="msg info">{t('remoteChanged')}</div>}
      {msg?.kind === 'err' && <div className="msg err">{msg.text}</div>}

      <Section title={t('secTournament')}>
        <Field label={t('name')} error={err('name')}>
          <input className="field" value={s.name} maxLength={120} onChange={e => setS({ name: e.target.value })} />
        </Field>
        <Field label={t('venue')} error={err('venue')}>
          <input className="field" value={s.venue} maxLength={120} onChange={e => setS({ venue: e.target.value })} />
        </Field>
      </Section>

      <Section title={t('secShape')}>
        <Field label={t('events')}>
          <Choice value={s.events} onChange={v => setS({ events: v })}
            options={[['KP', t('eventsKP')], ['K', t('eventsK')], ['P', t('eventsP')]]} />
        </Field>
        {s.events === 'KP' && (
          <Field label={t('order')}>
            <Choice value={s.order} onChange={v => setS({ order: v })}
              options={[['poomsaeFirst', t('orderPoomsaeFirst')], ['courtByCourt', t('orderCourtByCourt')], ['parallel', t('orderParallel')]]} />
          </Field>
        )}
        {s.events !== 'P' && (
          <Field label={t('thirdPlace')}>
            <Choice value={s.thirdPlace ? 'on' : 'off'} onChange={v => setS({ thirdPlace: v === 'on' })}
              options={[['off', t('thirdPlaceOff')], ['on', t('thirdPlaceOn')]]} />
          </Field>
        )}
        <Field label={t('resultEntry')}>
          <Choice value={s.resultEntry} onChange={v => setS({ resultEntry: v })}
            options={[['both', t('resultBoth')], ['court', t('resultCourt')], ['hq', t('resultHq')]]} />
        </Field>
        <div className="inline">
          <label className="check"><input type="checkbox" checked={s.mainFinals} onChange={e => setS({ mainFinals: e.target.checked })} /> {t('mainFinals')}</label>
          {s.mainFinals && (
            <Field label={t('mainFinalsFrom')} error={err('mainFinalsFrom')}>
              <input className="field narrow" type="time" value={s.mainFinalsFrom} onChange={e => setS({ mainFinalsFrom: e.target.value })} />
            </Field>
          )}
        </div>
        <div>
          <label className="check"><input type="checkbox" checked={s.publicNames} onChange={e => setS({ publicNames: e.target.checked })} /> {t('publicNames')}</label>
          <div className="help">{t('publicNamesHelp')}</div>
        </div>
        <Field label={t('ageBase')}>
          <Choice value={s.ageBase} onChange={v => setS({ ageBase: v })}
            options={[['eventDay', t('ageEventDay')], ['yearEnd', t('ageYearEnd')]]} />
        </Field>
      </Section>

      <Section title={t('secDays')} help={t('daysHelp')}>
        {err('days') && <div className="msg err">{err('days')}</div>}
        <div className="days">
          {draft.days.map((d, i) => (
            <div className="daycard" key={d.id}>
              <div className="row">
                <b>{t('day', { n: i + 1 })}</b>
                <span className="spacer" />
                {draft.days.length > 1 && <button className="btn sm ghost" onClick={() => removeDay(i)}>{t('removeDay')}</button>}
              </div>
              <div className="grid">
                <Field label={t('date')} error={err(`days.${i}.date`)}>
                  <input className="field" type="date" value={d.date} onChange={e => setDay(i, { date: e.target.value })} />
                </Field>
                <Field label={t('courts')} error={err(`days.${i}.courts`)}>
                  <select className="field" value={d.courts} onChange={e => setDay(i, { courts: Number(e.target.value) })}>
                    {range(1, MAX_COURTS).map(n => <option key={n} value={n}>{n}</option>)}
                  </select>
                </Field>
                {s.events === 'KP' && (
                  <Field label={t('split')} error={err(`days.${i}.poomsaeCourts`)}>
                    <select className="field" value={d.poomsaeCourts} onChange={e => setDay(i, { poomsaeCourts: Number(e.target.value) })}>
                      <option value={0}>{t('splitShared')}</option>
                      {range(1, d.courts - 1).map(n => <option key={n} value={n}>{t('splitFixed', { p: n, k: d.courts - n })}</option>)}
                    </select>
                  </Field>
                )}
                <Field label={t('start')} error={err(`days.${i}.start`)}>
                  <input className="field" type="time" value={d.start} onChange={e => setDay(i, { start: e.target.value })} />
                </Field>
                <Field label={t('endTarget')} error={err(`days.${i}.endTarget`)}>
                  <input className="field" type="time" value={d.endTarget} onChange={e => setDay(i, { endTarget: e.target.value })} />
                </Field>
                <Field label={t('lunch')} error={err(`days.${i}.lunchStart`) ?? err(`days.${i}.lunchMin`)}>
                  <div className="row nowrap">
                    <input className="field" type="time" value={d.lunchStart} onChange={e => setDay(i, { lunchStart: e.target.value })} />
                    {d.lunchStart && (
                      <select className="field" value={d.lunchMin} onChange={e => setDay(i, { lunchMin: Number(e.target.value) })}>
                        {range(15, 120, 15).map(n => <option key={n} value={n}>{t('minutes', { n })}</option>)}
                      </select>
                    )}
                  </div>
                </Field>
              </div>
            </div>
          ))}
        </div>
        {draft.days.length < MAX_DAYS && <button className="btn" onClick={addDay}>{t('addDay')}</button>}
      </Section>

      <Section title={t('secTimes')} help={t('timesHelp')}>
        <div className="row">
          <button className="btn sm" onClick={() => setCarry(true)}>{t('ctButton')}</button>
          <span className="small muted">{t('ctButtonHelp')}</span>
        </div>
        {carry && <CarryTimes t={t} settings={s} onUse={setS} onClose={() => setCarry(false)} />}
        {s.events !== 'P' && (
          <div className="subcard">
            <b>{t('bout')}</b>
            <div className="grid">
              <Field label={t('rounds')} error={err('bout.rounds')}>
                <select className="field" value={s.bout.rounds} onChange={e => setBout({ rounds: Number(e.target.value) })}>
                  {range(1, 5).map(n => <option key={n} value={n}>{n}</option>)}
                </select>
              </Field>
              <Field label={t('roundSec')} error={err('bout.roundSec')}>
                <Seconds value={s.bout.roundSec} lo={30} hi={300} onChange={v => setBout({ roundSec: v })} />
              </Field>
              <Field label={t('breakSec')} error={err('bout.breakSec')}>
                <Seconds value={s.bout.breakSec} lo={0} hi={120} onChange={v => setBout({ breakSec: v })} />
              </Field>
              <Field label={t('changeSec')} error={err('bout.changeSec')}>
                <Seconds value={s.bout.changeSec} lo={0} hi={300} onChange={v => setBout({ changeSec: v })} />
              </Field>
              <Field label={t('slackPct')} error={err('bout.slackPct')} help={t('slackHelp')}>
                <select className="field" value={s.bout.slackPct} onChange={e => setBout({ slackPct: Number(e.target.value) })}>
                  {range(0, 100, 5).map(n => <option key={n} value={n}>{n}%</option>)}
                </select>
              </Field>
            </div>
            <div className="estimate">{t('boutEstimate', { t: mss(boutSeconds(s.bout)) })}</div>
          </div>
        )}
        <div className="grid">
          {s.events !== 'K' && (
            <Field label={t('poomsaeSec')} error={err('poomsaeSec')} help={t('poomsaeHelp')}>
              <Seconds value={s.poomsaeSec} lo={60} hi={600} onChange={v => setS({ poomsaeSec: v })} />
            </Field>
          )}
          <Field label={t('restMin')} error={err('restMin')}>
            <Minutes value={s.restMin} hi={60} t={t} onChange={v => setS({ restMin: v })} />
          </Field>
          {s.events === 'KP' && (
            <>
              <Field label={t('crossMin')} error={err('crossMin')}>
                <Minutes value={s.crossMin} hi={60} t={t} onChange={v => setS({ crossMin: v })} />
              </Field>
              {s.order !== 'parallel' && (
                <Field label={t('switchMin')} error={err('switchMin')}>
                  <Minutes value={s.switchMin} hi={60} t={t} onChange={v => setS({ switchMin: v })} />
                </Field>
              )}
            </>
          )}
          <Field label={t('cap')} error={err('cap')} help={t('capHelp')}>
            <select className="field" value={s.cap} onChange={e => setS({ cap: Number(e.target.value) })}>
              {range(1, 10).map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </Field>
        </div>
      </Section>

      <Section title={t('secSeconds')} help={t('secondsHelp')}>
        <div>
          <label className="check"><input type="checkbox" checked={s.seconds} onChange={e => setS({ seconds: e.target.checked })} /> {t('secondsOn')}</label>
          <div className="help">{t('secondsOnHelp')}</div>
        </div>
        {s.seconds && <SecondsOf t={t} state={reply.state} of={s.secondsOf} error={err('secondsOf')} onChange={of => setS({ secondsOf: of })} />}
      </Section>

      <Section title={t('secReception')} help={t('receptionHelp')}>
        {s.events === 'P' ? <p className="help">{t('weighInNoK')}</p> : (
          <>
            <div>
              <label className="check"><input type="checkbox" checked={s.weighIn} onChange={e => setS({ weighIn: e.target.checked })} /> {t('weighIn')}</label>
              <div className="help">{t('weighInHelp')}</div>
            </div>
            {s.weighIn && (
              <Field label={t('weighTolerance')} error={err('weighTolerance')} help={t('weighToleranceHelp')}>
                <select className="field narrow" style={{ width: 'auto' }} value={s.weighTolerance} onChange={e => setS({ weighTolerance: Number(e.target.value) })}>
                  {[0, 0.1, 0.2, 0.3, 0.5, 1, 1.5, 2, 3].map(n => <option key={n} value={n}>{n ? t('kgN', { n }) : t('weighToleranceNone')}</option>)}
                </select>
              </Field>
            )}
          </>
        )}
      </Section>

      <Section title={t('secCalls')} help={t('callsHelp')}>
        <div className="grid">
          <Field label={t('callAhead')} error={err('callAhead')} help={t('callAheadHelp')}>
            <select className="field" value={s.callAhead} onChange={e => setS({ callAhead: Number(e.target.value) })}>
              {range(1, 20).map(n => <option key={n} value={n}>{t('boutsN', { n })}</option>)}
            </select>
          </Field>
          <Field label={t('waitAheadL')} error={err('waitAhead')} help={t('waitAheadHelp')}>
            <select className="field" value={s.waitAhead} onChange={e => setS({ waitAhead: Number(e.target.value) })}>
              {range(1, 10).map(n => <option key={n} value={n}>{t('boutsN', { n })}</option>)}
            </select>
          </Field>
          <Field label={t('alertAheadL')} error={err('alertAhead')} help={t('alertAheadHelp')}>
            <select className="field" value={s.alertAhead} onChange={e => setS({ alertAhead: Number(e.target.value) })}>
              {range(0, 20).map(n => <option key={n} value={n}>{n ? t('boutsN', { n }) : t('alertOff')}</option>)}
            </select>
          </Field>
        </div>
      </Section>
    </div>
  );
}

/** Seconds per club: one unless set; a club set back to one is left out of the record. */
function SecondsOf({ t, state, of, error, onChange }: { t: T; state: State; of: Record<string, number>; error: string | null; onChange: (of: Record<string, number>) => void }) {
  const clubs = useMemo(() => secondClubs(state), [state]);
  const people = useMemo(() => {
    const club = new Map(state.athletes.map(a => [a.id, a.club]));
    const n = new Map<string, number>();
    const seen = new Set<string>();
    for (const e of state.entries) if (!e.withdrawn) for (const a of e.athleteIds) {
      if (seen.has(a)) continue;
      seen.add(a);
      const c = club.get(a) ?? '';
      n.set(c, (n.get(c) ?? 0) + 1);
    }
    return n;
  }, [state]);
  const set = (club: string, n: number) => {
    const next = { ...of };
    if (n === 1) delete next[club]; else next[club] = n;
    onChange(next);
  };
  if (!clubs.length) return <p className="help">{t('secondsNoClubs')}</p>;
  return (
    <div>
      <div className="small"><b>{t('secondsClubs')}</b></div>
      <div className="secgrid">
        {clubs.map(c => (
          <label key={c} className="row nowrap secitem">
            <span className="grow">{c} <span className="small muted">{t('secondsPeople', { n: people.get(c) ?? 0 })}</span></span>
            <select className="field narrow" style={{ width: 'auto' }} value={of[c] ?? 1} onChange={e => set(c, Number(e.target.value))}>
              {Array.from({ length: MAX_SECONDS }, (_, i) => <option key={i} value={i + 1}>{t('secondsN', { n: i + 1 })}</option>)}
            </select>
          </label>
        ))}
      </div>
      {error && <span className="err-text">{error}</span>}
    </div>
  );
}

function Section({ title, help, children }: { title: string; help?: string; children: ReactNode }) {
  return (
    <section className="section">
      <h2>{title}</h2>
      {help && <p className="help">{help}</p>}
      <div className="section-body">{children}</div>
    </section>
  );
}

function Field({ label, error, help, children }: { label: string; error?: string | null; help?: string; children: ReactNode }) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    for (const el of box.current?.querySelectorAll('input, select, textarea') ?? [])
      if (!el.hasAttribute('aria-label') && !el.hasAttribute('aria-labelledby')) el.setAttribute('aria-labelledby', id);
  });
  return (
    // A div, not a label: a label around the option buttons would press the first one when its text is clicked.
    // The text still names the fields inside it, for screen readers.
    <div className={`lbl${error ? ' bad' : ''}`} ref={box}>
      <span id={id}>{label}</span>
      {children}
      {help && <span className="help">{help}</span>}
      {error && <span className="err-text">{error}</span>}
    </div>
  );
}

function Choice<V extends string>({ value, onChange, options }: { value: V; onChange: (v: V) => void; options: [V, string][] }) {
  return (
    <div className="choice" role="radiogroup">
      {options.map(([v, label]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** Seconds as m:ss, in steps of 15 s. A value off the steps (from an older record) is kept as its own option. */
function Seconds({ value, lo, hi, onChange }: { value: number; lo: number; hi: number; onChange: (v: number) => void }) {
  const opts = range(lo, hi, 15);
  if (!opts.includes(value)) opts.push(value), opts.sort((a, b) => a - b);
  return (
    <select className="field" value={value} onChange={e => onChange(Number(e.target.value))}>
      {opts.map(n => <option key={n} value={n}>{mss(n)}</option>)}
    </select>
  );
}

function Minutes({ value, hi, t, onChange }: { value: number; hi: number; t: T; onChange: (v: number) => void }) {
  const opts = [...new Set([...range(0, 20), ...range(25, hi, 5), value])].sort((a, b) => a - b);
  return (
    <select className="field" value={value} onChange={e => onChange(Number(e.target.value))}>
      {opts.map(n => <option key={n} value={n}>{t('minutes', { n })}</option>)}
    </select>
  );
}
