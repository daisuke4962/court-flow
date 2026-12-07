// The page for phones (competitors, parents, coaches): find a competitor by name, club or bout number and
// see their bouts — court and bout number, how many bouts to go (the biggest thing on screen), the
// expected time with its range — then each court's bouts, and brackets with results. On the link from
// outside the venue names may be left out; then people find their bouts by club and bout number.
import { useMemo, useState } from 'react';
import {
  boutNo, categoryBouts, clock, desksOfRows, placings, receptionRows,
  type Category, type Forecast, type PublicReply, type Range, type WaitItem,
} from '@court-flow/shared';
import { LANG_NAMES, type Lang, type T } from '../src/i18n.ts';
import { clubText, METHOD_KEY, roundText, shownName } from '../src/names.ts';
import { aheadText, WaitBoard } from '../src/Waiting.tsx';
import { NoticeBanner } from '../src/Messages.tsx';
import { useDay, useForecast, type DayData } from './View.tsx';

type Tab = 'find' | 'courts' | 'results';

/** For searching: no spaces, full-width as half-width, katakana as hiragana, lower case. */
const norm = (x: string) => x.normalize('NFKC').toLowerCase().replace(/\s/g, '')
  .replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60));
const span = (r: Range | undefined) => (r && r.lo >= 0 && r.hi - r.lo >= 120 ? `${clock(r.lo)}〜${clock(r.hi)}` : '');

export function Phone({ t, reply, now, offline, lang, setLang }: {
  t: T; reply: PublicReply; now: number; offline: boolean; lang: Lang; setLang: (l: Lang) => void;
}) {
  const d = useDay(reply, now);
  const fc = useForecast(d);
  const [tab, setTab] = useState<Tab>('find');
  const s = d.s;
  return (
    <div className="phone">
      <header className="phead">
        <div className="row nowrap">
          <b className="grow">{s.settings.name || t('appTitle')}</b>
          <select className="lang" value={lang} onChange={e => setLang(e.target.value as Lang)} aria-label={t('language')}>
            {(Object.keys(LANG_NAMES) as Lang[]).map(l => <option key={l} value={l}>{LANG_NAMES[l]}</option>)}
          </select>
        </div>
        <div className="ptabs" role="tablist">
          {(['find', 'courts', 'results'] as Tab[]).map(x => (
            <button key={x} role="tab" aria-selected={tab === x} className={tab === x ? 'on' : ''} onClick={() => setTab(x)}>
              {t(x === 'find' ? 'viewFind' : x === 'courts' ? 'viewCourts' : 'viewResults')}
            </button>
          ))}
        </div>
      </header>
      {offline && <div className="banner err">{t('viewOffline')}</div>}
      <NoticeBanner t={t} notices={reply.state.notices} />
      {reply.practice && <div className="practicebar"><b>{t('practiceOn')}</b><span>{t('practiceView')}</span></div>}
      <main className="pmain">
        {s.days.length > 1 && <p className="small muted">{t('viewDay', { n: s.days.indexOf(d.day) + 1, date: d.day.date })}</p>}
        {tab === 'find' ? <Find t={t} d={d} fc={fc} />
          : tab === 'courts' ? <Courts t={t} d={d} />
          : <Results t={t} d={d} />}
        <p className="help">{t(d.live ? 'viewTimesHelp' : 'viewPlannedHelp')}</p>
      </main>
    </div>
  );
}

function Find({ t, d, fc }: { t: T; d: DayData; fc: Forecast | null }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const s = d.s;
  const key = norm(q);
  // Where reception is split over desks: each competitor's desk on this day.
  const plan = s.desks[d.day.id];
  const desks = useMemo(() => (plan ? desksOfRows(s, d.day.id, receptionRows(s, d.day.id)) : null), [s, d.day.id, plan]);
  const hits = useMemo(() => {
    if (!key) return [];
    // A bout number: both its sides.
    if (/^\d{1,2}-\d{1,4}$/.test(key) && d.tt) {
      const b = d.tt.bouts.find(x => boutNo(x) === key);
      if (!b) return [];
      const cb = categoryBouts(s, b.catId, d.tt.M)?.bouts.find(x => x.task.id === b.task);
      const ids = cb?.label.kind === 'score' ? (s.draws[b.catId]?.slots ?? []) : cb?.sides ?? [];
      return ids.filter((x): x is string => !!x);
    }
    return s.entries.filter(e => !e.withdrawn && s.assigned[e.id]).filter(e => {
      const text = [shownName(e, d.athletes), ...e.athleteIds.map(id => d.athletes.get(id)?.kana ?? ''), clubText(e, d.athletes)].join('|');
      return norm(text).includes(key);
    }).map(e => e.id).slice(0, 60);
  }, [key, s, d.tt, d.athletes]);

  return (
    <div className="pfind">
      <input className="field bigfield" type="search" value={q} onChange={e => { setQ(e.target.value); setOpen(null); }}
        placeholder={t(d.names ? 'viewSearch' : 'viewSearchNoNames')} aria-label={t('viewFind')} />
      {!d.names && <p className="help">{t('viewNoNames')}</p>}
      {key && !hits.length && <p className="muted">{t('viewNoHits')}</p>}
      {hits.map(id => {
        const e = d.es.get(id);
        if (!e) return null;
        const cat = s.categories.find(c => c.id === s.assigned[id]);
        const name = shownName(e, d.athletes);
        // A pair or team whose members check in at different desks names each one's desk.
        const ds = desks ? e.athleteIds.filter(a => desks.has(a)).map(a => [a, desks.get(a)!] as const) : [];
        const deskText = !ds.length ? '' : ds.every(x => x[1] === ds[0][1]) ? t('deskName', { n: ds[0][1] })
          : ds.map(([a, n]) => `${d.athletes.get(a)?.name ? `${d.athletes.get(a)!.name} ` : ''}${t('deskName', { n })}`).join('、');
        const next = d.queues?.flat().filter(it => it.sides.includes(id)).sort((a, b) => a.start - b.start)[0];
        return (
          <div key={id} className="pcard">
            <button className="phit" onClick={() => setOpen(open === id ? null : id)} aria-expanded={open === id}>
              <span className="grow">
                {name ? <><b>{name}</b> <span className="small muted">{clubText(e, d.athletes)}</span></> : <b>{clubText(e, d.athletes)}</b>}
                <span className="small muted block">{cat?.name}</span>
                {deskText && <span className="small block pdesk">{t('viewDesk', { desk: deskText })}</span>}
              </span>
              {next && <span className="pbadge"><b>{boutNo(next.bout)}</b> {aheadText(t, next, d.now)}</span>}
            </button>
            {open === id && cat && <EntryBouts t={t} d={d} fc={fc} id={id} cat={cat} />}
          </div>
        );
      })}
    </div>
  );
}

/** One competitor's bouts: those to come first (with "if they win"), then those fought, and their place. */
function EntryBouts({ t, d, fc, id, cat }: { t: T; d: DayData; fc: Forecast | null; id: string; cat: Category }) {
  const s = d.s;
  if (!d.tt || !d.tt.M.index.has(cat.id)) {
    const i = s.days.findIndex(x => x.id === (cat.dayId || s.days[0].id));
    return <p className="small muted">{i >= 0 && s.days[i].id !== d.day.id ? t('viewOtherDay', { n: i + 1 }) : t('viewNoTimes')}</p>;
  }
  const tt = d.tt;
  const items = (d.queues ?? []).flat().filter(it => it.sides.includes(id)).sort((a, b) => a.start - b.start);
  const cbs = categoryBouts(s, cat.id, tt.M)?.bouts ?? [];
  const fought = cbs.filter(b => b.result && b.sides.includes(id));
  const place = placings(s, cat.id).find(p => p.entryId === id);
  const other = (it: WaitItem | { sides: (string | null)[]; bout?: WaitItem['bout'] }, i: number) => {
    const x = it.sides[i];
    if (x) { const e = d.es.get(x); return shownName(e, d.athletes) || (e ? clubText(e, d.athletes) : '?'); }
    const f = it.bout?.feeds[i];
    const from = f && (f.k === 'win' || f.k === 'lose') ? tt.byTask[f.task] : undefined;
    return from ? t(f!.k === 'win' ? 'sideWinner' : 'sideLoser', { no: boutNo(from) }) : t('sideTbd');
  };
  return (
    <div className="pbouts">
      {place && <div className="pplace">{t('placeN', { n: place.place })}</div>}
      {items.map(it => {
        const me = it.sides.indexOf(id);
        const kyorugi = it.bout.label.kind !== 'score';
        const range = span(fc?.start[it.bout.task]);
        const ifWin = kyorugi ? tt.bouts.filter(b => tt.M.done[b.task] < 0 && b.feeds.some(f => f.k === 'win' && f.task === it.bout.task)) : [];
        return (
          <div key={`${it.catId}|${it.key}`} className="pbout">
            <div className="row nowrap">
              <span className="pno">{boutNo(it.bout)}</span>
              <span className="pahead grow">{aheadText(t, it, d.now)}</span>
            </div>
            <div>{t('viewAt', { t: clock(it.start) })}{range && <span className="muted"> ({range})</span>}</div>
            <div className="small">{roundText(it.bout.label, t)}{kyorugi && me >= 0 && <> · <span className={`corner ${me === 0 ? 'blue' : 'red'}`}>{t(me === 0 ? 'colBlue' : 'colRed')}</span> · {t('viewVs', { who: other(it, 1 - me) })}</>}</div>
            {it.ready[me] && it.ready[me] !== 'tbd' && <span className={`wchip ${it.ready[me]}`}>{t(it.ready[me] === 'here' ? 'waitHere' : it.ready[me] === 'elsewhere' ? 'waitElsewhere' : 'waitMissing')}</span>}
            {ifWin.map(b => <div key={b.task} className="small muted">{t('viewIfWin', { no: boutNo(b), t: clock(b.start) })}</div>)}
          </div>
        );
      })}
      {!items.length && !place && !fought.length && <p className="small muted">{t('viewNoTimes')}</p>}
      {fought.length > 0 && (
        <div className="pfought">
          {fought.map(b => {
            const won = b.result!.winner === id;
            const no = tt.byTask[b.task.id];
            const me = b.sides.indexOf(id);
            return (
              <div key={b.key} className="small">
                {no && <b>{boutNo(no)} </b>}{roundText(b.label, t)} · {t('viewVs', { who: other(b, 1 - me) })} ·{' '}
                <b className={won ? 'ok-text' : 'muted'}>{t(won ? 'resWin' : 'viewLost')}</b>
                {cat.event === 'K' && ` ${t(METHOD_KEY[b.result!.method])}`}{b.result!.score && ` ${b.result!.score}`}
              </div>
            );
          })}
        </div>
      )}
      {cat.format === 'score' && s.scores[cat.id]?.[id] && <div className="small">{t('colScore')}: <b>{s.scores[cat.id][id].score}</b></div>}
    </div>
  );
}

function Courts({ t, d }: { t: T; d: DayData }) {
  if (!d.tt || !d.queues) return <p className="muted">{t('staffNoPlan')}</p>;
  return <WaitBoard ctx={{ t, s: d.s, tt: d.tt, es: d.es, athletes: d.athletes, now: d.now }} queues={d.queues} upTo={2} />;
}

/** Brackets and results, one category at a time. */
function Results({ t, d }: { t: T; d: DayData }) {
  const s = d.s;
  const first = s.days[0]?.id;
  const cats = s.categories.filter(c => (c.dayId || first) === d.day.id && s.draws[c.id]);
  const [catId, setCatId] = useState(cats[0]?.id ?? '');
  const cat = cats.find(c => c.id === catId) ?? cats[0];
  if (!cat) return <p className="muted">{t('resNone')}</p>;
  const cbs = categoryBouts(s, cat.id, d.tt?.M)?.bouts ?? [];
  const places = placings(s, cat.id);
  const who = (x: string | null) => {
    if (!x) return <span className="muted">{t('sideTbd')}</span>;
    const e = d.es.get(x);
    const n = shownName(e, d.athletes);
    return n ? <>{n} <span className="small muted">{e ? clubText(e, d.athletes) : ''}</span></> : <>{e ? clubText(e, d.athletes) : '?'}</>;
  };
  // Bouts grouped by round, in order.
  const rounds: { title: string; bouts: typeof cbs }[] = [];
  for (const b of cbs) {
    const title = roundText(b.label, t);
    const last = rounds[rounds.length - 1];
    if (last && last.title === title) last.bouts.push(b); else rounds.push({ title, bouts: [b] });
  }
  const order = cat.format === 'score' ? (s.draws[cat.id]?.slots ?? []).filter((x): x is string => !!x && s.assigned[x] === cat.id) : [];
  return (
    <div className="presults">
      <select className="field bigfield" value={cat.id} onChange={e => setCatId(e.target.value)} aria-label={t('viewCategory')}>
        {cats.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      {places.length > 0 && (
        <div className="subcard">
          {places.map(p => <div key={p.entryId}><b className="place">{t('placeN', { n: p.place })}</b> {who(p.entryId)}</div>)}
        </div>
      )}
      {cat.format === 'score' ? (
        <div className="subcard">
          {order.map((x, i) => (
            <div key={x} className="row nowrap">
              <span className="muted">{i + 1}</span>
              <span className="grow">{who(x)}</span>
              <b>{s.scores[cat.id]?.[x]?.score ?? ''}</b>
            </div>
          ))}
        </div>
      ) : rounds.map(r => (
        <section key={r.title} className="subcard">
          <b>{r.title}</b>
          {r.bouts.map(b => {
            const no = d.tt?.byTask[b.task.id];
            return (
              <div key={b.key} className="pres">
                {no && <b className="bno">{boutNo(no)}</b>}
                {b.sides.map((x, i) => (
                  <div key={i} className={`pside ${b.result ? (b.result.winner === x ? 'win' : 'lose') : ''}`}>
                    <span className={`corner ${i === 0 ? 'blue' : 'red'}`}>{t(i === 0 ? 'colBlue' : 'colRed')}</span> {who(x)}
                    {b.result?.winner === x && <span className="wmark"> {t('resWin')}{cat.event === 'K' ? ` · ${t(METHOD_KEY[b.result.method])}` : ''}{b.result.score ? ` ${b.result.score}` : ''}</span>}
                  </div>
                ))}
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
