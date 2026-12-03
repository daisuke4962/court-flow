// Certificates. Most organisers have their own paper with everything printed but the winner's details;
// some print the whole certificate on plain paper. A layout says where each detail goes, as a box in
// millimetres from the paper's top left corner, how big it is written, and which way: down the page
// (Japanese certificates) or across (overseas ones). The layout is kept with the tournament, carried to
// the next one, and can be saved as a file for another PC or another organiser.

export const CERT_FIELDS = ['title', 'place', 'category', 'name', 'club', 'body', 'date', 'tournament', 'signer'] as const;
export type CertFieldKey = (typeof CERT_FIELDS)[number];

export interface CertField {
  on: boolean;
  /** The box: left and top edges, width and height, in mm from the paper's top left corner. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Letter size in points. A detail too long for its box is made smaller to fit. */
  size: number;
  /** Written down the page (right to left), not across. */
  vertical: boolean;
  /** Where in the box along the writing: start (left, or top when vertical), middle or end. */
  align: 'start' | 'center' | 'end';
}

export type Paper = 'A4' | 'B4' | 'A3';
/** Width and height in mm, upright. B4 is the Japanese size. */
export const PAPER_MM: Record<Paper, [number, number]> = { A4: [210, 297], B4: [257, 364], A3: [297, 420] };

export interface CertLayout {
  paper: Paper;
  landscape: boolean;
  /** The language of the place and the date. */
  lang: 'ja' | 'en';
  /** Japanese dates: the era (令和8年) or the western year (2026年). */
  era: 'wareki' | 'seireki';
  /** 第一位 / 1st Place, or 優勝・準優勝 / Champion, Runner-up. */
  placeStyle: 'number' | 'word';
  /** Certificates for places down to this one. */
  upTo: number;
  /** A pair or team: a certificate for each member, or one for the entry. */
  members: 'each' | 'entry';
  /** Plain paper: a frame is printed around the certificate. */
  frame: boolean;
  font: 'mincho' | 'gothic';
  /** Moves everything by this much (mm), for a printer that does not print quite where it should. */
  dx: number;
  dy: number;
  title: string;
  /** May name {tournament}, {category} and {place}. */
  body: string;
  signer: string;
  /** After the name: 殿, 様, or nothing. */
  suffix: string;
  /** YYYY-MM-DD, or '' for each category's own day. */
  date: string;
  fields: Record<CertFieldKey, CertField>;
}

const f = (x: number, y: number, w: number, h: number, size: number, vertical: boolean, align: CertField['align'] = 'start', on = true): CertField =>
  ({ on, x, y, w, h, size, vertical, align });

/**
 * A starting layout: Japanese style (A4 upright, written down the page, read from the right) or
 * overseas style (A4 on its side, written across). `plain` prints the title and a frame too.
 */
export function certPreset(kind: 'vertical' | 'horizontal', lang: 'ja' | 'en', plain = false): CertLayout {
  const ja = lang === 'ja';
  const texts = {
    title: ja ? '賞状' : 'Certificate of Achievement',
    body: ja ? 'あなたは本大会において頭書の成績を収められましたのでその栄誉をたたえこれを賞します' : 'In recognition of outstanding achievement',
    signer: '',
    suffix: ja ? '殿' : '',
  };
  const base = { lang, era: 'wareki' as const, placeStyle: 'number' as const, upTo: 3, members: 'each' as const, frame: plain, font: 'mincho' as const, dx: 0, dy: 0, date: '', ...texts };
  if (kind === 'vertical') {
    return {
      ...base, paper: 'A4', landscape: false,
      fields: {
        title: f(160, 25, 30, 110, 44, true, 'center', plain),
        place: f(140, 30, 16, 130, 24, true),
        category: f(122, 30, 14, 200, 16, true),
        club: f(106, 70, 12, 160, 13, true, 'center'),
        name: f(84, 60, 20, 190, 30, true, 'center'),
        body: f(56, 30, 24, 230, 17, true),
        date: f(44, 100, 10, 150, 13, true),
        tournament: f(30, 60, 12, 200, 15, true),
        signer: f(16, 110, 12, 160, 15, true, 'end'),
      },
    };
  }
  return {
    ...base, paper: 'A4', landscape: true,
    fields: {
      title: f(20, 20, 257, 22, 34, false, 'center', plain),
      name: f(20, 62, 257, 20, 30, false, 'center'),
      club: f(20, 84, 257, 10, 14, false, 'center'),
      place: f(20, 100, 257, 16, 26, false, 'center'),
      category: f(20, 118, 257, 10, 16, false, 'center'),
      body: f(40, 132, 217, 16, 13, false, 'center'),
      tournament: f(20, 152, 257, 10, 15, false, 'center'),
      date: f(40, 172, 100, 10, 13, false, 'start'),
      signer: f(157, 172, 100, 10, 13, false, 'end'),
    },
  };
}

/** The paper's width and height in mm, as it lies. */
export function paperSize(l: Pick<CertLayout, 'paper' | 'landscape'>): [number, number] {
  const [w, h] = PAPER_MM[l.paper];
  return l.landscape ? [h, w] : [w, h];
}

/** The same layout on another paper size: boxes and letters grow or shrink with the paper. */
export function onPaper(l: CertLayout, paper: Paper, landscape: boolean): CertLayout {
  const [w0, h0] = paperSize(l);
  const [w1, h1] = paperSize({ paper, landscape });
  const sx = w1 / w0, sy = h1 / h0, ss = Math.min(sx, sy);
  const r = (v: number) => Math.round(v * 2) / 2;
  const fields = Object.fromEntries(CERT_FIELDS.map(k => {
    const x = l.fields[k];
    return [k, { ...x, x: r(x.x * sx), y: r(x.y * sy), w: r(x.w * sx), h: r(x.h * sy), size: Math.max(4, Math.round(x.size * ss)) }];
  })) as Record<CertFieldKey, CertField>;
  return { ...l, paper, landscape, fields };
}

const num = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const str = (v: unknown, max: number) => typeof v === 'string' && v.length <= max;

/** What is wrong with a layout (field names); empty when it can be used. */
export function checkCertificate(l: CertLayout): string[] {
  if (!l || typeof l !== 'object') return ['format'];
  const out: string[] = [];
  if (!(l.paper in PAPER_MM)) out.push('paper');
  if (typeof l.landscape !== 'boolean' || typeof l.frame !== 'boolean') out.push('format');
  if (!['ja', 'en'].includes(l.lang)) out.push('lang');
  if (!['wareki', 'seireki'].includes(l.era)) out.push('era');
  if (!['number', 'word'].includes(l.placeStyle)) out.push('placeStyle');
  if (!Number.isInteger(l.upTo) || l.upTo < 1 || l.upTo > 3) out.push('upTo');
  if (!['each', 'entry'].includes(l.members)) out.push('members');
  if (!['mincho', 'gothic'].includes(l.font)) out.push('font');
  if (!num(l.dx, -30, 30)) out.push('dx');
  if (!num(l.dy, -30, 30)) out.push('dy');
  if (!str(l.title, 100)) out.push('title');
  if (!str(l.body, 500)) out.push('body');
  if (!str(l.signer, 200)) out.push('signer');
  if (!str(l.suffix, 10)) out.push('suffix');
  if (typeof l.date !== 'string' || (l.date !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(l.date))) out.push('date');
  if (!l.fields || typeof l.fields !== 'object') return [...out, 'fields'];
  for (const k of CERT_FIELDS) {
    const x = l.fields[k];
    if (!x || typeof x.on !== 'boolean' || typeof x.vertical !== 'boolean' || !['start', 'center', 'end'].includes(x.align)
      || !num(x.x, -50, 450) || !num(x.y, -50, 450) || !num(x.w, 1, 450) || !num(x.h, 1, 450) || !num(x.size, 4, 200)) out.push(`fields.${k}`);
  }
  return out;
}

// ---------- the words ----------

const DIGIT = '〇一二三四五六七八九';

/** A number in kanji, as written down the page: 12 → 十二, 20 → 二十. Over 99, digit by digit. */
export function kanjiNumber(n: number): string {
  if (n < 10) return DIGIT[n];
  if (n < 100) {
    const tens = Math.floor(n / 10), ones = n % 10;
    return `${tens > 1 ? DIGIT[tens] : ''}十${ones ? DIGIT[ones] : ''}`;
  }
  return String(n).split('').map(c => DIGIT[+c]).join('');
}

const ORD = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/** The place in words: 第一位 (第1位 across the page), 優勝, 1st Place, Champion. */
export function placeText(place: number, l: Pick<CertLayout, 'lang' | 'placeStyle'>, vertical: boolean): string {
  if (l.lang === 'en') {
    if (l.placeStyle === 'word' && place <= 2) return place === 1 ? 'Champion' : 'Runner-up';
    return `${ORD(place)} Place`;
  }
  if (l.placeStyle === 'word' && place <= 2) return place === 1 ? '優勝' : '準優勝';
  return `第${vertical ? kanjiNumber(place) : place}位`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** A date (YYYY-MM-DD) as written on a certificate: 令和八年十二月四日, 2026年12月4日, December 4, 2026. */
export function dateText(iso: string, l: Pick<CertLayout, 'lang' | 'era'>, vertical: boolean): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return '';
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  if (l.lang === 'en') return `${MONTHS[mo - 1]} ${d}, ${y}`;
  const n = (v: number) => (vertical ? kanjiNumber(v) : String(v));
  let year = vertical ? String(y).split('').map(c => DIGIT[+c]).join('') : String(y);
  if (l.era === 'wareki') {
    const [era, first] = iso >= '2019-05-01' ? ['令和', 2018] : iso >= '1989-01-08' ? ['平成', 1988] : ['', 0];
    if (era) year = `${era}${y - first === 1 ? '元' : n(y - first)}`;
  }
  return `${year}年${n(mo)}月${n(d)}日`;
}

/** The body text with {tournament}, {category} and {place} filled in. */
export function fillText(text: string, v: { tournament: string; category: string; place: string }): string {
  return text.replace(/\{(tournament|category|place)\}/g, (_, k: keyof typeof v) => v[k]);
}
