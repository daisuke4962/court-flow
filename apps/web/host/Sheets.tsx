// The printed sheets. Each `.sheet` is one A4 page (or more, for a long list); the screen shows them as
// pages too, so what is seen is what prints.
import type { ReactNode } from 'react';
import {
  ageOn, entryName, roundRobinRounds, roundsOf,
  type Athlete, type Category, type Draw, type Entry, type State,
} from '@court-flow/shared';
import type { T } from '../src/i18n.ts';
import { conditionText, FORMAT } from './Categories.tsx';

export interface SheetContext {
  t: T;
  s: State;
  athletes: Map<string, Athlete>;
  members: Map<string, Entry[]>;
  on: string;
}

/** The day a category is held on, as written in the settings (or nothing). */
export function dateOf(c: Category, s: State): string {
  const d = s.days.find(x => x.id === c.dayId) ?? s.days[0];
  return d?.date ?? '';
}

export const clubText = (e: Entry, athletes: Map<string, Athlete>) =>
  [...new Set(e.athleteIds.map(id => athletes.get(id)?.club ?? '').filter(Boolean))].join('・');

/** The entries of a category in the order they are listed: the draw's order, else by reading. */
export function listed(c: Category, x: SheetContext): { e: Entry; no: number | null }[] {
  const es = x.members.get(c.id) ?? [];
  const d = x.s.draws[c.id];
  const byId = new Map(es.map(e => [e.id, e]));
  if (d) {
    const placed = d.slots.filter((id): id is string => !!id && byId.has(id));
    const rest = es.filter(e => !placed.includes(e.id));
    return [...placed.map((id, i) => ({ e: byId.get(id)!, no: i + 1 })), ...rest.map(e => ({ e, no: null }))];
  }
  const key = (e: Entry) => (e.type === 'single' ? x.athletes.get(e.athleteIds[0])?.kana || entryName(e, x.athletes) : entryName(e, x.athletes));
  return [...es].sort((a, b) => key(a).localeCompare(key(b), 'ja')).map(e => ({ e, no: null }));
}

function Head({ c, x, sub }: { c: Category; x: SheetContext; sub?: string }) {
  const { t, s } = x;
  const d = s.draws[c.id];
  const n = (x.members.get(c.id) ?? []).filter(e => !e.withdrawn).length;
  return (
    <header className="sheethead">
      <div className="tourn"><span>{s.settings.name || t('untitled')}</span><span>{dateOf(c, s)}</span></div>
      <h1>{c.name}{sub && <small> {sub}</small>}</h1>
      <div className="meta">
        {conditionText(c, t)} · {t(FORMAT[c.format])} · {t('entriesN', { n })}
        {d && !d.locked && <span className="draft">{t('draftMark')}</span>}
      </div>
    </header>
  );
}

// ---------- entry lists ----------

export function EntryListSheet({ c, x }: { c: Category; x: SheetContext }) {
  const { t } = x;
  const seeds = x.s.seeds[c.id] ?? [];
  const k = c.event === 'K';
  const rows = listed(c, x);
  return (
    <section className="sheet flow">
      <Head c={c} x={x} sub={t('listTitle')} />
      <table className="ptable">
        <thead>
          <tr>
            <th className="n">{t('colNo')}</th><th>{t('colName')}</th><th>{t('colKana')}</th><th>{t('colClub')}</th>
            <th>{t('colSex')}</th><th>{t('colAge')}</th><th>{t('colGrade')}</th>{k && <th>{t('colWeight')}</th>}<th>{t('colRank')}</th>
            {k && <th className="box">{t('colWeighIn')}</th>}<th>{t('colNote')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ e, no }) => {
            const people = e.athleteIds.map(id => x.athletes.get(id)).filter((a): a is Athlete => !!a);
            const one = e.type === 'single' ? people[0] : undefined;
            const seed = seeds.indexOf(e.id) + 1;
            const col = (f: (a: Athlete) => string) => people.map(f).filter(Boolean).join(' / ');
            return (
              <tr key={e.id} className={e.withdrawn ? 'off' : ''}>
                <td className="n">{no ?? ''}</td>
                <td><b>{entryName(e, x.athletes)}</b>{e.type !== 'single' && <div className="small">{people.map(a => a.name).join('・')}</div>}</td>
                <td className="small">{col(a => a.kana)}</td>
                <td>{clubText(e, x.athletes)}</td>
                <td>{col(a => (a.sex === 'M' ? t('sexM') : a.sex === 'F' ? t('sexF') : ''))}</td>
                <td>{col(a => { const g = ageOn(a.birth, x.on); return g === null ? '' : String(g); })}</td>
                <td>{col(a => a.grade)}</td>
                {k && <td className="num">{one?.weight != null ? t('kg', { n: one.weight }) : ''}</td>}
                <td>{col(a => a.rank)}</td>
                {k && <td className="box" />}
                <td className="small">
                  {seed > 0 && <span>{t('seedMark', { n: seed })} </span>}
                  {e.withdrawn && <span>{t('withdrawnTag')} </span>}
                  {col(a => a.note)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

// ---------- brackets ----------

type Row = { no: number | null; seed: number; name: string; club: string; off: boolean } | null;

const ROW = 30, NAME_W = 330, COL_W = 54, TAIL = 24;

/**
 * A bracket drawn as lines: names down the left, one column per round to the right. An entry facing a
 * bye runs straight on to the second round. `labels` names the winner's line (for a block's final).
 */
function BracketSvg({ rows, title, maxH = 232, no }: { rows: Row[]; title?: string; maxH?: number; no?: (round: number, match: number) => string | undefined }) {
  const S = rows.length;
  const R = roundsOf(S);
  const width = NAME_W + R * COL_W + TAIL;
  const height = S * ROW + 8;
  const lines: ReactNode[] = [];
  // y of each line at the current level; null where a bye leaves nobody.
  let ys: (number | null)[] = rows.map((r, i) => (r ? (i + 1) * ROW : null));
  rows.forEach((r, i) => {
    if (!r) return;
    const y = (i + 1) * ROW;
    lines.push(<line key={`u${i}`} x1={0} y1={y} x2={NAME_W} y2={y} />);
    if (r.no !== null) lines.push(<text key={`n${i}`} x={4} y={y - 8} className="no">{r.no}</text>);
    lines.push(<text key={`t${i}`} x={34} y={y - 8} className={r.off ? 'nm off' : 'nm'}>{r.seed > 0 ? `(${r.seed}) ` : ''}{r.name}</text>);
    lines.push(<text key={`c${i}`} x={NAME_W - 4} y={y - 8} className="cl" textAnchor="end">{r.club}</text>);
  });
  for (let r = 1; r <= R; r++) {
    const x0 = NAME_W + (r - 1) * COL_W, x1 = x0 + COL_W;
    const next: (number | null)[] = [];
    for (let m = 0; m < ys.length; m += 2) {
      const a = ys[m], b = ys[m + 1];
      if (a !== null && b !== null) {
        const mid = (a + b) / 2;
        lines.push(<line key={`v${r}-${m}`} x1={x0} y1={a} x2={x0} y2={b} />);
        lines.push(<line key={`h${r}-${m}`} x1={x0} y1={mid} x2={x1} y2={mid} />);
        const label = no?.(r, m / 2 + 1);
        if (label) lines.push(<text key={`bn${r}-${m}`} x={x0 + 3} y={mid - 4} className="bno">{label}</text>);
        next.push(mid);
      } else {
        const y = a ?? b;
        if (y !== null) lines.push(<line key={`b${r}-${m}`} x1={x0} y1={y} x2={x1} y2={y} />);
        next.push(y);
      }
    }
    ys = next;
  }
  if (ys[0] !== null) lines.push(<line key="tail" x1={NAME_W + R * COL_W} y1={ys[0]} x2={width} y2={ys[0]} className="win" />);
  return (
    // Fits the page: never taller than `maxH` mm (the header and footer share the A4 page), never blown up.
    <svg className="bsvg" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMinYMin meet"
      style={{ maxWidth: `${width * 1.15}px`, maxHeight: `${maxH}mm` }} role="img" aria-label={title}>
      <g className="lines">{lines}</g>
    </svg>
  );
}

const BLOCK = 32;
const blockName = (i: number) => String.fromCharCode(65 + i);

/**
 * A bracket on its pages. `nos` gives the bout numbers, keyed "round-match" (the bout's place in the
 * whole bracket), and "third" for the third-place bout, when the day has a timetable.
 */
export function BracketSheets({ c, d, x, nos }: { c: Category; d: Draw; x: SheetContext; nos?: Map<string, string> }) {
  const { t } = x;
  const es = new Map((x.members.get(c.id) ?? []).map(e => [e.id, e]));
  const seeds = x.s.seeds[c.id] ?? [];
  let no = 0;
  const rows: Row[] = d.slots.map(id => {
    const e = id ? es.get(id) : undefined;
    if (!e) return null;
    no++;
    return { no, seed: seeds.indexOf(e.id) + 1, name: entryName(e, x.athletes) + (e.withdrawn ? ` ${t('withdrawnShort')}` : ''), club: clubText(e, x.athletes), off: e.withdrawn };
  });
  const third = nos?.get('third');
  const foot = <p className="sheetfoot">{t(x.s.settings.thirdPlace ? 'thirdPlaceNote' : 'twoBronze')}{third && ` ${t('thirdBoutNo', { no: third })}`}{nos?.size ? ` ${t('boutNosNote')}` : ''}</p>;
  const at = (round: number, match: number) => nos?.get(`${round}-${match}`);
  if (rows.length <= BLOCK) {
    return <section className="sheet"><Head c={c} x={x} /><BracketSvg rows={rows} title={c.name} no={at} />{foot}</section>;
  }
  const blockRounds = roundsOf(BLOCK);
  // A big bracket goes on several pages, one block of 32 each; the blocks' winners meet in a final block.
  const blocks = rows.length / BLOCK;
  return (
    <>
      {Array.from({ length: blocks }, (_, b) => (
        <section key={b} className="sheet">
          <Head c={c} x={x} sub={t('blockN', { b: blockName(b), n: blocks })} />
          <BracketSvg rows={rows.slice(b * BLOCK, (b + 1) * BLOCK)} title={`${c.name} ${blockName(b)}`} maxH={b === blocks - 1 ? 185 : 232}
            no={(r, m) => at(r, b * (BLOCK >> r) + m)} />
          {b === blocks - 1 ? <>
            <h2 className="finalhead">{t('finalBlock')}</h2>
            <BracketSvg rows={Array.from({ length: blocks }, (_, i) => ({ no: null, seed: 0, name: t('blockWinner', { b: blockName(i) }), club: '', off: false }))} maxH={40}
              no={(r, m) => at(blockRounds + r, m)} />
            {foot}
          </> : <p className="sheetfoot">{t('blockGoesOn')}</p>}
        </section>
      ))}
    </>
  );
}

// ---------- round robin and score order ----------

export function RoundRobinSheet({ c, d, x }: { c: Category; d: Draw; x: SheetContext }) {
  const { t } = x;
  const es = new Map((x.members.get(c.id) ?? []).map(e => [e.id, e]));
  const ids = d.slots.filter((id): id is string => !!id && es.has(id));
  return (
    <section className="sheet">
      <Head c={c} x={x} />
      <table className="ptable rrgrid">
        <thead>
          <tr>
            <th className="n">{t('colNo')}</th><th>{t('colName')}</th>
            {ids.map((_, i) => <th key={i} className="cell">{i + 1}</th>)}
            <th className="cell">{t('colWins')}</th><th className="cell">{t('colPlace')}</th>
          </tr>
        </thead>
        <tbody>
          {ids.map((id, i) => {
            const e = es.get(id)!;
            return (
              <tr key={id} className={e.withdrawn ? 'off' : ''}>
                <td className="n">{i + 1}</td>
                <td><b>{entryName(e, x.athletes)}</b><div className="small">{clubText(e, x.athletes)}</div></td>
                {ids.map((_, j) => <td key={j} className={`cell${i === j ? ' self' : ''}`} />)}
                <td className="cell" /><td className="cell" />
              </tr>
            );
          })}
        </tbody>
      </table>
      <h2 className="finalhead">{t('rrRounds')}</h2>
      <ol className="rrprint">
        {roundRobinRounds(ids.length).map((round, r) => (
          <li key={r}><b>{t('rrRound', { n: r + 1 })}</b> {round.map(([a, b]) => `${a + 1} − ${b + 1}`).join('　/　')}</li>
        ))}
      </ol>
    </section>
  );
}

export function ScoreOrderSheet({ c, d, x }: { c: Category; d: Draw; x: SheetContext }) {
  const { t } = x;
  const es = new Map((x.members.get(c.id) ?? []).map(e => [e.id, e]));
  const ids = d.slots.filter((id): id is string => !!id && es.has(id));
  return (
    <section className="sheet flow">
      <Head c={c} x={x} sub={t('performOrder')} />
      <table className="ptable">
        <thead>
          <tr>
            <th className="n">{t('colOrder')}</th><th>{t('colName')}</th><th>{t('colClub')}</th>
            <th className="score">{t('colFirst')}</th><th className="score">{t('colSecond')}</th><th className="score">{t('colScore')}</th><th className="cell">{t('colPlace')}</th>
          </tr>
        </thead>
        <tbody>
          {ids.map((id, i) => {
            const e = es.get(id)!;
            return (
              <tr key={id} className={e.withdrawn ? 'off' : ''}>
                <td className="n">{i + 1}</td>
                <td><b>{entryName(e, x.athletes)}</b>{e.type !== 'single' && <div className="small">{e.athleteIds.map(a => x.athletes.get(a)?.name).join('・')}</div>}</td>
                <td>{clubText(e, x.athletes)}</td>
                <td className="score" /><td className="score" /><td className="score" /><td className="cell" />
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
