// Awards, as HQ and the awards desk's device show them: each category that is over, first finished
// first, with its places; calling the winners to the awards area and reading the places out; and a
// tap once the medals are handed out. The medals are counted for the day: in all, handed out, to come.
// HQ adds printing the category's certificates through `onPrint`.
import { useMemo, useState, type ReactNode } from 'react';
import {
  awaitingAward, categoryDone, clock, entryName, finishedAt, hasResults, medalCount, placeText, placings,
  type Action, type Athlete, type Category, type Day, type Entry, type Medals, type State,
} from '@court-flow/shared';
import type { T } from './i18n.ts';
import { nowSec } from './clock.ts';
import { reading, useCaller } from './Announce.tsx';
import { clubText } from './names.ts';

const isJa = () => document.documentElement.lang !== 'en';

export interface Winner { place: number; e: Entry }

/** A category's prize places (1 to 3), best first. */
export function winnersOf(s: State, c: Category, es: Map<string, Entry>): Winner[] {
  return placings(s, c.id).filter(p => p.place <= 3).map(p => ({ place: p.place, e: es.get(p.entryId)! })).filter(w => w.e);
}

/** "Winners of …, please come to the awards area: names." */
export function awardCallText(t: T, c: Category, ws: Winner[], athletes: Map<string, Athlete>): string {
  const ja = isJa();
  const names = ws.map(w => t('callName', { name: reading(w.e, athletes, ja) })).join(ja ? '、' : ', ');
  return `${t('awCallHead', { cat: c.name })} ${names}${ja ? '。' : '.'}`;
}

/** The places read out, third first: "第3位、…選手、所属。… 第1位、…". */
export function awardAnnounceText(t: T, c: Category, ws: Winner[], athletes: Map<string, Athlete>): string {
  const ja = isJa();
  const [sep, end] = ja ? ['、', '。'] : [', ', '.'];
  const lines = [...ws].sort((a, b) => b.place - a.place).map(w => {
    const club = clubText(w.e, athletes);
    return `${placeText(w.place, { lang: ja ? 'ja' : 'en', placeStyle: 'number' }, false)}${sep}${t('callName', { name: reading(w.e, athletes, ja) })}${club ? `${sep}${club}` : ''}${end}`;
  });
  return [t('awAnnounceHead', { cat: c.name }), ...lines].join(' ');
}

/** A pair's or team's members, when the entry has a name of its own (else the name already lists them). */
function memberLine(e: Entry, athletes: Map<string, Athlete>): string {
  if (e.athleteIds.length < 2) return '';
  const m = e.athleteIds.map(id => athletes.get(id)?.name ?? '?').join('・');
  return m === entryName(e, athletes) ? '' : m;
}

function MedalLine({ t, label, m }: { t: T; label: string; m: Medals }) {
  return <span className="tag idle">{label} {t('awMedals', { g: m.gold, s: m.silver, b: m.bronze })}</span>;
}

export function AwardsBoard({ t, s, day, send, onPrint }: {
  t: T; s: State; day: Day;
  send: (a: Action) => Promise<boolean>;
  /** HQ: prints a category's certificates. */
  onPrint?: (c: Category) => ReactNode;
}) {
  const caller = useCaller(t);
  const [showGiven, setShowGiven] = useState(false);
  const es = useMemo(() => new Map(s.entries.map(e => [e.id, e])), [s.entries]);
  const athletes = useMemo(() => new Map(s.athletes.map(a => [a.id, a])), [s.athletes]);
  const first = s.days[0]?.id;
  const cats = useMemo(() => s.categories.filter(c => (c.dayId || first) === day.id), [s.categories, first, day.id]);
  const waiting = awaitingAward(s, cats);
  const given = cats.filter(c => s.awarded[c.id] !== undefined).sort((a, b) => s.awarded[b.id] - s.awarded[a.id]);
  const running = cats.filter(c => s.awarded[c.id] === undefined && hasResults(s, c.id) && !categoryDone(s, c.id));
  const medals = medalCount(s, cats);

  const mark = (c: Category, done: boolean) => {
    if (!done && !confirm(t('awUndoConfirm', { cat: c.name }))) return;
    void send({ t: 'awarded', categoryId: c.id, done, at: nowSec() });
  };

  return (
    <div className="awards">
      <div className="row awmedals">
        <MedalLine t={t} label={t('awMedalsAll')} m={medals.all} />
        <MedalLine t={t} label={t('awMedalsGiven')} m={medals.given} />
        <MedalLine t={t} label={t('awMedalsToCome')} m={medals.toCome} />
      </div>
      {running.length > 0 && <p className="small muted">{t('awRunning', { n: running.length, names: running.map(c => c.name).join('・') })}</p>}
      {!waiting.length && <p className="muted">{t('awNone')}</p>}
      {waiting.map(c => {
        const ws = winnersOf(s, c, es);
        return (
          <section key={c.id} className="awcard">
            <div className="row">
              <b className="grow awcat">{c.name}</b>
              <span className="small muted">{t('awFinished', { t: clock(finishedAt(s, c.id)) })}</span>
            </div>
            <ol className="awplaces">
              {ws.map(w => (
                <li key={w.e.id} className={`p${w.place}`}>
                  <span className="awplace">{t('placeN', { n: w.place })}</span>
                  <span className="grow"><b>{entryName(w.e, athletes)}</b>{memberLine(w.e, athletes) && <span className="small muted"> {memberLine(w.e, athletes)}</span>}</span>
                  <span className="small muted">{clubText(w.e, athletes)}</span>
                </li>
              ))}
            </ol>
            <div className="row awbtns">
              <button className="btn sm callbtn" onClick={() => caller.speak(awardCallText(t, c, ws, athletes))}>🔊 {t('awCall')}</button>
              <button className="btn sm callbtn" onClick={() => caller.speak(awardAnnounceText(t, c, ws, athletes))}>🔊 {t('awAnnounce')}</button>
              {onPrint?.(c)}
              <span className="spacer" />
              <button className="btn primary" onClick={() => mark(c, true)}>{t('awDone')}</button>
            </div>
          </section>
        );
      })}
      {given.length > 0 && (
        <details className="subcard" open={showGiven} onToggle={e => setShowGiven((e.target as HTMLDetailsElement).open)}>
          <summary><b>{t('awGiven', { n: given.length })}</b></summary>
          {given.map(c => (
            <div key={c.id} className="row awgiven">
              <span className="grow">{c.name}</span>
              <span className="small muted">{clock(s.awarded[c.id])}</span>
              <button className="btn sm ghost" onClick={() => mark(c, false)}>{t('recUndo')}</button>
            </div>
          ))}
        </details>
      )}
      {caller.bar}
    </div>
  );
}
