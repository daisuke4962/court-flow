// Turning an entry sheet into athletes and entries. Sheets differ from one tournament to the next, so
// each column is matched to a field (guessed from its heading, then confirmed by the organiser), and
// every value is read leniently: full-width digits, 和暦 dates, "○" for yes, "kg" after a weight.
import {
  blankAthlete, isRealDate, personKey, TEAM_MAX, TEAM_MIN,
  type Athlete, type Entry, type EntryType, type Sex,
} from './entries.ts';
import { readNat } from './nations.ts';

// ---------- CSV ----------

/** Splits CSV or tab-separated text into rows. Handles quotes, doubled quotes, CRLF and a BOM. */
export function parseCsv(text: string): string[][] {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const nl = text.indexOf('\n');
  const first = nl < 0 ? text : text.slice(0, nl);
  const delim = [',', '\t', ';'].map(d => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(v => v.trim() !== ''));
}

// ---------- fields ----------

export const FIELDS = [
  'name', 'lastName', 'firstName', 'kana', 'lastKana', 'firstKana',
  'sex', 'birth', 'grade', 'club', 'nat', 'region', 'weight', 'rank',
  'events', 'kyorugi', 'poomsae', 'category', 'kyorugiCategory', 'poomsaeCategory',
  'poomsaeType', 'group', 'note',
] as const;
export type Field = typeof FIELDS[number];
/** Column index -> field; a column not in the map is ignored. */
export type Mapping = Record<number, Field>;

const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s　_\-・()（）［］\[\]【】:：*＊※]/g, '');

// Headings people write, by field. Compared after `norm`, exact first, then "contains".
const SYNONYMS: Record<Field, string[]> = {
  name: ['氏名', '名前', '選手名', 'お名前', 'name', 'fullname', '選手氏名'],
  lastName: ['姓', '氏', 'lastname', 'surname', 'familyname'],
  firstName: ['名', 'firstname', 'givenname'],
  kana: ['ふりがな', 'フリガナ', 'よみがな', 'ヨミガナ', 'かな', 'カナ', 'kana', 'しめい', 'シメイ', '氏名かな', '氏名カナ'],
  lastKana: ['せい', 'セイ', '姓かな', '姓カナ', 'せいかな'],
  firstKana: ['めい', 'メイ', '名かな', '名カナ', 'めいかな'],
  sex: ['性別', '男女', 'sex', 'gender'],
  birth: ['生年月日', '誕生日', 'birth', 'birthday', 'dateofbirth', 'dob', '生年'],
  grade: ['学年', 'grade', 'schoolyear'],
  nat: ['国籍', '国', '国名', 'nationality', 'country', 'nat', 'noc', 'nation'],
  region: ['都道府県', '県', '地域', '地区', '支部', 'region', 'prefecture', 'area'],
  club: ['所属', '所属道場', '道場', '道場名', 'クラブ', 'チーム', '団体名', 'club', 'dojang', 'team', '所属先', '所属団体'],
  weight: ['体重', '申告体重', 'weight', 'kg', '体重kg'],
  rank: ['級段', '級', '段', '級・段', '段級', 'rank', 'belt', 'dan', 'poom', '帯'],
  events: ['種目', '出場種目', 'event', 'events', '参加種目'],
  kyorugi: ['キョルギ', 'きょるぎ', '組手', 'kyorugi', 'sparring', 'キョルギ出場'],
  poomsae: ['プムセ', 'ぷむせ', '型', 'poomsae', 'forms', 'プムセ出場'],
  category: ['カテゴリ', 'カテゴリー', '階級', '部門', 'category', 'division', 'クラス'],
  kyorugiCategory: ['キョルギカテゴリ', 'キョルギ階級', 'キョルギ部門', 'kyorugicategory', 'kyorugidivision', '組手階級'],
  poomsaeCategory: ['プムセカテゴリ', 'プムセ階級', 'プムセ部門', 'poomsaecategory', 'poomsaedivision', '型部門'],
  poomsaeType: ['個人ペア団体', 'プムセ区分', '区分', '個人団体', 'poomsaetype', 'type'],
  group: ['ペア名', 'チーム名', '組名', 'グループ', 'ペア団体名', 'pair', 'group', 'teamname', 'pairname'],
  note: ['備考', 'メモ', 'note', 'notes', 'remarks', 'コメント'],
};

/**
 * Guesses a field for each heading. `learned` (heading -> field from earlier imports) wins; then exact
 * synonyms, then headings that contain a synonym. A field is given to one column only.
 */
export function guessMapping(headings: string[], learned: Record<string, Field> = {}): Mapping {
  const out: Mapping = {};
  const used = new Set<Field>();
  const keys = headings.map(norm);
  const give = (i: number, f: Field) => { if (out[i] === undefined && !used.has(f)) { out[i] = f; used.add(f); } };
  keys.forEach((k, i) => { const f = learned[k]; if (k && f && (FIELDS as readonly string[]).includes(f)) give(i, f); });
  keys.forEach((k, i) => {
    for (const f of FIELDS) if (SYNONYMS[f].some(s => norm(s) === k)) { give(i, f); break; }
  });
  keys.forEach((k, i) => {
    if (!k || k.length > 20) return;
    // Longer synonyms first, so "キョルギ階級" is not taken by "階級".
    const cands = FIELDS.flatMap(f => SYNONYMS[f].map(s => [f, norm(s)] as const)).filter(([, s]) => s.length >= 2).sort((a, b) => b[1].length - a[1].length);
    for (const [f, s] of cands) if (k.includes(s)) { give(i, f); break; }
  });
  return out;
}

/** What to remember from a confirmed mapping: heading -> field. */
export function learnMapping(headings: string[], m: Mapping): Record<string, Field> {
  const out: Record<string, Field> = {};
  for (const [i, f] of Object.entries(m)) { const k = norm(headings[+i] ?? ''); if (k) out[k] = f; }
  return out;
}

// ---------- values ----------

const clean = (s: string | undefined) => (s ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();

export function readSex(s: string): Sex | null {
  const v = norm(s);
  if (!v) return '';
  if (['m', 'male', 'man', 'boy', '男', '男子', '男性', 'おとこ', '♂'].includes(v)) return 'M';
  if (['f', 'w', 'female', 'woman', 'girl', '女', '女子', '女性', 'おんな', '♀'].includes(v)) return 'F';
  return null;
}

const ERAS: Record<string, number> = { m: 1867, t: 1911, s: 1925, h: 1988, r: 2018, 明治: 1867, 大正: 1911, 昭和: 1925, 平成: 1988, 令和: 2018 };

/** A birth date in any common form -> YYYY-MM-DD, '' if empty, null if unreadable. */
export function readDate(s: string): string | null {
  const v = clean(s).replace(/元年/, '1年');
  if (!v) return '';
  const fmt = (y: number, m: number, d: number) => {
    const out = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return isRealDate(out) ? out : null;
  };
  let m = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(v);
  if (m) return fmt(+m[1], +m[2], +m[3]);
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (m) return fmt(+m[1], +m[2], +m[3]);
  m = /^(明治|大正|昭和|平成|令和|[mtshr])\s*(\d{1,2})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/i.exec(v);
  if (m) return fmt(ERAS[m[1].toLowerCase()] + +m[2], +m[3], +m[4]);
  // An Excel date serial that came through as a number (1900 date system).
  if (/^\d{4,5}$/.test(v) && +v > 3000 && +v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + +v * 86400000);
    return fmt(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  return null;
}

/** A weight in kg: "45.2", "４５ｋｇ", "45.2kg". '' -> null; unreadable -> NaN. */
export function readWeight(s: string): number | null {
  const v = clean(s).toLowerCase().replace(/kg|キロ|ｋｇ/g, '').trim();
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : NaN;
}

const NO = ['', '×', 'x', '-', '−', 'ー', '0', 'no', 'n', 'なし', '無', 'いいえ', '不参加', '出ない', 'false'];
/** A yes/no column: anything written there counts as yes, except the usual ways of writing no. */
export const readFlag = (s: string) => !NO.includes(norm(s));

/** An "events" column: キョルギ, プムセ, 両方, K/P, 組手・型 … */
export function readEvents(s: string): { K: boolean; P: boolean } | null {
  const v = norm(s);
  if (!v || NO.includes(v)) return { K: false, P: false };
  if (/両方|both|全|all/.test(v) || v === 'kp' || v === 'pk') return { K: true, P: true };
  const K = /キョルギ|きょるぎ|組手|kyorugi|sparring|^k$|k[,、/&+]|[,、/&+]k$/.test(v);
  const P = /プムセ|ぷむせ|型|poomsae|forms|^p$|p[,、/&+]|[,、/&+]p$/.test(v);
  return K || P ? { K, P } : null;
}

export function readType(s: string): EntryType | null {
  const v = norm(s);
  if (!v || /個人|indiv|single|solo/.test(v)) return 'single';
  if (/ペア|pair|ぺあ/.test(v)) return 'pair';
  if (/団体|チーム|team|group/.test(v)) return 'team';
  return null;
}

// ---------- rows -> athletes and entries ----------

export type RowProblem = 'name' | 'sex' | 'birth' | 'weight' | 'events' | 'type' | 'nat';

export interface ParsedRow {
  /** 1-based row number in the sheet, as Excel shows it. */
  line: number;
  athlete: Athlete;
  K: boolean;
  P: boolean;
  pType: EntryType;
  group: string;
  kCategory: string;
  pCategory: string;
  problems: RowProblem[];
}

/** Reads each data row with the mapping. Ids come from `newId`. Rows with no name at all are left out. */
export function readRows(rows: string[][], headerRow: number, m: Mapping, newId: () => string): ParsedRow[] {
  const col = (f: Field) => { for (const [i, g] of Object.entries(m)) if (g === f) return +i; return -1; };
  const c = Object.fromEntries(FIELDS.map(f => [f, col(f)])) as Record<Field, number>;
  const get = (r: string[], f: Field) => (c[f] >= 0 ? r[c[f]] ?? '' : '');
  const out: ParsedRow[] = [];
  rows.forEach((r, i) => {
    if (i <= headerRow) return;
    const problems: RowProblem[] = [];
    const name = clean(get(r, 'name')) || [clean(get(r, 'lastName')), clean(get(r, 'firstName'))].filter(Boolean).join(' ');
    if (!name && r.every(v => !clean(v))) return;
    if (!name) problems.push('name');
    const kana = clean(get(r, 'kana')) || [clean(get(r, 'lastKana')), clean(get(r, 'firstKana'))].filter(Boolean).join(' ');
    let sex = readSex(get(r, 'sex'));
    if (sex === null) { problems.push('sex'); sex = ''; }
    let birth = readDate(get(r, 'birth'));
    if (birth === null) { problems.push('birth'); birth = ''; }
    let weight = readWeight(get(r, 'weight'));
    if (weight !== null && (Number.isNaN(weight) || weight < 10 || weight > 250)) { problems.push('weight'); weight = null; }
    // Which events: an "events" column, or yes/no columns per event. With neither, kyorugi or
    // poomsae is taken from a category column when there is one, else the row is entered in nothing.
    let K = false, P = false;
    if (c.events >= 0) {
      const ev = readEvents(get(r, 'events'));
      if (ev) ({ K, P } = ev); else problems.push('events');
    }
    if (c.kyorugi >= 0) K = K || readFlag(get(r, 'kyorugi'));
    if (c.poomsae >= 0) P = P || readFlag(get(r, 'poomsae'));
    const kCategory = clean(get(r, 'kyorugiCategory'));
    const pCategory = clean(get(r, 'poomsaeCategory'));
    if (c.events < 0 && c.kyorugi < 0 && c.poomsae < 0) { K = !!kCategory; P = !!pCategory; }
    let pType = readType(get(r, 'poomsaeType'));
    if (pType === null) { problems.push('type'); pType = 'single'; }
    const group = clean(get(r, 'group'));
    if (pType !== 'single' && P === false && c.events < 0 && c.poomsae < 0) P = true;
    const category = clean(get(r, 'category'));
    const athlete: Athlete = {
      ...blankAthlete(newId()),
      name, kana, sex, birth, weight,
      grade: clean(get(r, 'grade')), club: clean(get(r, 'club')), rank: clean(get(r, 'rank')), note: clean(get(r, 'note')),
    };
    // Only sheets with these columns give athletes the fields (older records have neither).
    if (c.nat >= 0) {
      const nat = readNat(get(r, 'nat'));
      if (nat === null) problems.push('nat');
      athlete.nat = nat ?? '';
    }
    if (c.region >= 0) athlete.region = clean(get(r, 'region'));
    out.push({
      line: i + 1, athlete, K, P, pType, group,
      kCategory: kCategory || (K && !P ? category : ''),
      pCategory: pCategory || (P && !K ? category : ''),
      problems,
    });
  });
  return out;
}

export interface ImportPlan {
  athletes: Athlete[];
  entries: Entry[];
  /** Rows of people already registered (same name and birth date), left out. */
  skippedExisting: ParsedRow[];
  /** Rows repeating an earlier row of the same file, left out. */
  skippedRepeat: ParsedRow[];
  /** Pairs and teams whose member count does not fit; their members are kept, the group is not made. */
  badGroups: { label: string; type: EntryType; lines: number[] }[];
}

/**
 * Builds what to add. Rows with a problem in `problems` are still taken (with the field left blank)
 * unless `skipRows` lists them. People already registered are left out unless `keepExisting`.
 */
export function planImport(parsed: ParsedRow[], existing: Athlete[], newId: () => string,
  opt: { keepExisting?: boolean; skipRows?: Set<number> } = {}): ImportPlan {
  const known = new Map(existing.map(a => [personKey(a), a.id]));
  const seen = new Map<string, string>();
  const plan: ImportPlan = { athletes: [], entries: [], skippedExisting: [], skippedRepeat: [], badGroups: [] };
  const groups = new Map<string, { type: EntryType; label: string; ids: string[]; lines: number[]; cat: string }>();
  for (const r of parsed) {
    if (opt.skipRows?.has(r.line) || !r.athlete.name) continue;
    const k = personKey(r.athlete);
    if (seen.has(k)) { plan.skippedRepeat.push(r); continue; }
    if (known.has(k) && !opt.keepExisting) { plan.skippedExisting.push(r); continue; }
    seen.set(k, r.athlete.id);
    plan.athletes.push(r.athlete);
    const id = r.athlete.id;
    if (r.K) plan.entries.push({ id: newId(), event: 'K', type: 'single', athleteIds: [id], label: '', categoryHint: r.kCategory, withdrawn: false });
    if (r.P && r.pType === 'single') plan.entries.push({ id: newId(), event: 'P', type: 'single', athleteIds: [id], label: '', categoryHint: r.pCategory, withdrawn: false });
    if (r.P && r.pType !== 'single') {
      // Without a group name, the members of a pair or team cannot be told apart from other groups.
      const label = r.group || `${r.athlete.club}`;
      const gk = `${r.pType}|${label}|${r.pCategory}`;
      const g = groups.get(gk) ?? { type: r.pType, label, ids: [], lines: [], cat: r.pCategory };
      g.ids.push(id); g.lines.push(r.line);
      groups.set(gk, g);
    }
  }
  for (const g of groups.values()) {
    const n = g.ids.length;
    const ok = g.type === 'pair' ? n === 2 : n >= TEAM_MIN && n <= TEAM_MAX;
    if (!ok) { plan.badGroups.push({ label: g.label, type: g.type, lines: g.lines }); continue; }
    plan.entries.push({ id: newId(), event: 'P', type: g.type, athleteIds: g.ids, label: g.label, categoryHint: g.cat, withdrawn: false });
  }
  return plan;
}

/** The first row that looks like headings: the first with at least two cells filled in. */
export function guessHeaderRow(rows: string[][]): number {
  const i = rows.findIndex(r => r.filter(v => v.trim()).length >= 2);
  return i < 0 ? 0 : i;
}
