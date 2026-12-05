// The CSV files: built from the tournament as it stands, downloaded by the browser.
import { ageOn, dateText, entryName, placeText, rankLabel, safeFileName, toCsv, type Category, type Entry, type State } from '@court-flow/shared';
import type { T } from '../src/i18n.ts';
import { conditionText, FORMAT } from './Categories.tsx';
import { certDate, certLayoutOf } from './Certificates.tsx';
import { boutLines, catStatus, clubPlaceText, clubResults, memberNames, scoreLines, STATUS_KEY, winners } from './ResultSheets.tsx';
import { clubText, dateOf, listed, type SheetContext } from './Sheets.tsx';

type Cells = (string | number | null)[];

const typeKey = (c: { type: string }) => (c.type === 'pair' ? 'pair' : c.type === 'team' ? 'team' : 'single');

/** Every entry, category by category, then those not in one. One row per athlete (a pair has two). */
export function entriesCsv(x: SheetContext): string {
  const { t, s } = x;
  const rows: Cells[] = [[
    t('colCategory'), t('catEvent'), t('catType'), t('colNo'), t('colEntry'), t('colName'), t('colKana'), t('colClub'), t('colSex'),
    t('colBirth'), t('colAge'), t('colGrade'), t('colWeight'), t('colRank'), t('colSeed'), t('withdrawnTag'), t('colNote'),
  ]];
  const add = (cat: Category | null, list: ReturnType<typeof listed>) => {
    const seeds = cat ? s.seeds[cat.id] ?? [] : [];
    for (const { e, no } of list) {
      for (const id of e.athleteIds) {
        const a = x.athletes.get(id);
        if (!a) continue;
        rows.push([
          cat?.name ?? t('notSorted'), t(e.event === 'K' ? 'catK' : 'catP'), t(typeKey(e)), no, entryName(e, x.athletes), a.name, a.kana, a.club,
          a.sex === 'M' ? t('sexM') : a.sex === 'F' ? t('sexF') : '', a.birth, ageOn(a.birth, x.on), a.grade, e.event === 'K' ? a.weight : null, a.rank,
          seeds.includes(e.id) ? seeds.indexOf(e.id) + 1 : null, e.withdrawn ? '1' : '', a.note,
        ]);
      }
    }
  };
  for (const c of s.categories) add(c, listed(c, x));
  add(null, s.entries.filter(e => !s.assigned[e.id]).map(e => ({ e, no: null })));
  return toCsv(rows);
}

/** One row per category: its conditions, format, day, size and draw. */
export function categoriesCsv(x: SheetContext): string {
  const { t, s } = x;
  const rows: Cells[] = [[
    t('colCategory'), t('catEvent'), t('catType'), t('catSex'), t('ageMin'), t('ageMax'), t('grades'), t('weightOverL'), t('weightUpToL'),
    t('rankMin'), t('rankMax'), t('colConditions'), t('format'), t('colDay'), t('colCount'), t('colDraw'),
  ]];
  for (const c of s.categories) {
    const n = (x.members.get(c.id) ?? []).filter(e => !e.withdrawn).length;
    const d = s.draws[c.id];
    rows.push([
      c.name, t(c.event === 'K' ? 'catK' : 'catP'), t(typeKey(c)), c.sex === 'M' ? t('sexM') : c.sex === 'F' ? t('sexF') : t('sexX'),
      c.ageMin, c.ageMax, c.grades.join('・'), c.weightOver, c.weightUpTo,
      c.rankMin === null ? null : rankLabel(c.rankMin), c.rankMax === null ? null : rankLabel(c.rankMax),
      conditionText(c, t), t(FORMAT[c.format]), dateOf(c, s) || t('day', { n: Math.max(1, s.days.findIndex(dd => dd.id === c.dayId) + 1) }), n,
      d ? t(d.locked ? 'stLocked' : 'stDrawn') : t('stNone'),
    ]);
  }
  return toCsv(rows);
}

/** The draws: one row per place (a bracket's byes included), in order. */
export function drawsCsv(x: SheetContext): string {
  const { t, s } = x;
  const rows: Cells[] = [[t('colCategory'), t('format'), t('colPlaceNo'), t('colBout1'), t('colNo'), t('colEntry'), t('colClub'), t('colSeed'), t('colDraw')]];
  for (const c of s.categories) {
    const d = s.draws[c.id];
    if (!d) continue;
    const es = new Map((x.members.get(c.id) ?? []).map(e => [e.id, e]));
    const seeds = s.seeds[c.id] ?? [];
    let no = 0;
    d.slots.forEach((id, i) => {
      const e = id ? es.get(id) : undefined;
      if (e) no++;
      rows.push([
        c.name, t(FORMAT[c.format]), i + 1, d.format === 'bracket' ? Math.floor(i / 2) + 1 : null, e ? no : null,
        e ? entryName(e, x.athletes) : t('bye'), e ? clubText(e, x.athletes) : '', e && seeds.includes(e.id) ? seeds.indexOf(e.id) + 1 : null,
        t(d.locked ? 'stLocked' : 'stDrawn'),
      ]);
    });
  }
  return toCsv(rows);
}

/** The prize winners (3rd and above) of the given categories, for the awards. */
export function winnersCsv(x: SheetContext, cats: Category[]): string {
  const { t } = x;
  // The place in words and the date, as on the certificates, for printing them by mail merge in Word.
  const L = certLayoutOf(x);
  const rows: Cells[] = [[t('colCategory'), t('catEvent'), t('colPlace'), t('colEntry'), t('colClub'), t('colMembers'), t('colStatus'), t('colCertPlace'), t('colCertDate')]];
  for (const c of cats) {
    const st = t(STATUS_KEY[catStatus(x, c)]);
    const ws = winners(x, c);
    const date = dateText(certDate(L, c, x), L, L.fields.date.vertical);
    if (!ws.length) rows.push([c.name, t(c.event === 'K' ? 'catK' : 'catP'), null, '', '', '', st, '', date]);
    for (const w of ws) rows.push([
      c.name, t(c.event === 'K' ? 'catK' : 'catP'), w.place, w.e ? entryName(w.e, x.athletes) : '', w.e ? clubText(w.e, x.athletes) : '',
      w.e ? memberNames(w.e, x) : '', st, placeText(w.place, L, L.fields.place.vertical), date,
    ]);
  }
  return toCsv(rows);
}

/** Each club's competitors and how they placed (a pair from two clubs under both). */
export function clubResultsCsv(x: SheetContext, cats: Category[]): string {
  const { t } = x;
  const rows: Cells[] = [[t('colClub'), t('colCategory'), t('catEvent'), t('colEntry'), t('colMembers'), t('colPlace'), t('crResult'), t('colStatus')]];
  for (const r of clubResults(x, cats)) for (const row of r.rows) rows.push([
    r.club, row.c.name, t(row.c.event === 'K' ? 'catK' : 'catP'), entryName(row.e, x.athletes), memberNames(row.e, x), row.place, clubPlaceText(t, row), t(STATUS_KEY[row.st]),
  ]);
  return toCsv(rows);
}

// Excel reads "2-1" as the 1st of February. Bout numbers go in two columns (court, order), and a score
// like "2-1" is written with an en dash, which Excel leaves as it is.
const courtOrder = (no: string): Cells => { const m = /^(\d+)-(\d+)$/.exec(no); return m ? [+m[1], +m[2]] : [null, null]; };
const notDate = (score: string) => (/^\d+-\d+$/.test(score) ? score.replace('-', '–') : score);

/** Every bout of the given categories with its result; a score category, one row per performer with its place. */
export function resultsCsv(x: SheetContext, cats: Category[], nos: Map<string, string>): string {
  const { t } = x;
  const rows: Cells[] = [[
    t('colCategory'), t('catEvent'), t('colCourt'), t('colOrderOnCourt'), t('colRound'), t('colBlue'), t('colBlueClub'), t('colRed'), t('colRedClub'),
    t('colWinner'), t('resMethod'), t('colScoreAny'), t('colPlace'), t('colEnd'),
  ]];
  const nm = (e: Entry | undefined) => (e ? entryName(e, x.athletes) : '');
  const cl = (e: Entry | undefined) => (e ? clubText(e, x.athletes) : '');
  for (const c of cats) {
    const ev = t(c.event === 'K' ? 'catK' : 'catP');
    if (c.format === 'score') {
      for (const l of scoreLines(x, c)) rows.push([c.name, ev, null, l.order, t('colOrder'), nm(l.e), cl(l.e), '', '', '', '', l.score, l.place, l.end]);
      continue;
    }
    for (const l of boutLines(x, c, nos)) rows.push([
      c.name, ev, ...courtOrder(l.no), l.round, nm(l.sides[0]), cl(l.sides[0]), nm(l.sides[1]), cl(l.sides[1]), nm(l.winner), l.method, notDate(l.score),
      null, l.end,
    ]);
  }
  return toCsv(rows);
}

export function download(text: string, name: string, s: State, t: T) {
  const file = `${safeFileName(s.settings.name || t('untitled'))}_${name}.csv`;
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = file;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return file;
}
