// The CSV files: built from the tournament as it stands, downloaded by the browser.
import { ageOn, entryName, rankLabel, safeFileName, toCsv, type Category, type State } from '@court-flow/shared';
import type { T } from '../src/i18n.ts';
import { conditionText, FORMAT } from './Categories.tsx';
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
