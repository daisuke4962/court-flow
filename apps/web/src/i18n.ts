import { useEffect, useState } from 'react';

// Every on-screen string. To add a language, copy `ja`, translate it, and add it to DICTS and
// LANG_NAMES; the `Dict` type makes the compiler list anything left untranslated.

const ja = {
  appTitle: 'Court Flow',
  language: '言語',
  online: '接続中',
  offline: 'サーバーにつながっていません。再接続を待っています。',
  version: 'バージョン {v}',
  untitled: '（名前なし）',

  navSettings: '大会設定',
  navEntries: 'エントリー',
  navCategories: 'カテゴリ',
  navDraw: '抽選・トーナメント表',
  navPrint: '印刷・書き出し',
  later: 'この画面は次の段階で作ります。',

  // records
  records: '大会の記録',
  recordsHelp: '大会ごとに記録のファイルが1つできます。前の大会を開き直すこともできます。',
  newTournament: '新しい大会',
  keepSettings: '今の設定（日程と時間）を引き継ぐ',
  newConfirm: '新しい大会を始めます。今の大会の記録はそのまま残ります。',
  open: '開く',
  current: '開いている大会',
  started: '作成 {d}',
  close: '閉じる',
  skippedWarn: '記録のうち {n} 行を読み込めませんでした。内容を確認してください。',

  // saving
  save: '保存',
  saved: '保存しました',
  discard: '変更を取り消す',
  unsaved: '保存していない変更があります',
  stale: '別の画面で先に変更されたため、保存できませんでした。最新の内容を表示しています。もう一度入力してください。',
  remoteChanged: '別の画面で変更がありました。保存すると、この画面の内容で上書きします。',
  saveFailed: '保存できませんでした。',
  diskFailed: 'サーバーに届かないか、記録を書き込めませんでした。もう一度押してください。',
  fixFirst: '赤い項目を直してから保存してください。',

  // settings: tournament
  secTournament: '大会',
  name: '大会名',
  venue: '会場',

  secShape: '種目と進め方',
  events: '種目',
  eventsK: 'キョルギのみ',
  eventsP: 'プムセのみ',
  eventsKP: '両方',
  order: '両方のときの順番',
  orderPoomsaeFirst: '会場全体でプムセ → キョルギ',
  orderCourtByCourt: 'コートごとにプムセ → キョルギ',
  orderParallel: '混ぜて並行',
  thirdPlace: '3位決定戦',
  thirdPlaceOff: 'なし（銅メダル2つ）',
  thirdPlaceOn: 'あり（3位と4位を分ける）',
  resultEntry: '結果を入力する場所',
  resultCourt: '各コート',
  resultHq: '本部',
  resultBoth: '両方',
  mainFinals: '決勝をメインコートでまとめて行う',
  mainFinalsFrom: '決勝の開始',
  publicNames: '会場の外の公開ページに選手名を出す',
  publicNamesHelp: '出さない場合は道場名と試合番号で探します。会場内の画面には常に名前を出します。',
  ageBase: '年齢の基準日',
  ageEventDay: '大会当日',
  ageYearEnd: 'その年の12月31日',

  // settings: days
  secDays: '日程とコート',
  daysHelp: '数日にわたる大会は日を足します。カテゴリは日ごとに割り当て、タイムスケジュールも日ごとに作ります。',
  day: '{n}日目',
  date: '日付',
  courts: 'コート数',
  split: 'コートの分け方',
  splitShared: '全コート兼用',
  splitFixed: 'プムセ{p}面＋キョルギ{k}面',
  start: '開始',
  endTarget: '終了の目標',
  lunch: '昼休み',
  lunchNone: 'なし',
  minutes: '{n}分',
  addDay: '日を足す',
  removeDay: 'この日を消す',

  // settings: times
  secTimes: '時間',
  timesHelp: 'タイムスケジュールの目安に使います。カテゴリごとに変えることもできます（次の段階）。',
  bout: 'キョルギ1試合',
  rounds: 'ラウンド数',
  roundSec: '1ラウンド',
  breakSec: 'ラウンド間の休み',
  slackPct: '中断の見込み',
  slackHelp: '電子防具の不具合、レフェリーの時計停止、けがなど。戦う時間に対する割合。',
  changeSec: '入れ替え',
  boutEstimate: '1試合の見込み：約 {t}',
  poomsaeSec: 'プムセ1人（1組）',
  poomsaeHelp: '2本の演技、採点、入れ替えまで。',
  restMin: '選手の休憩（同じ種目の次の試合まで）',
  crossMin: '種目間の間隔（プムセ → キョルギ）',
  switchMin: 'コートの切り替え（プムセ → キョルギ）',
  cap: '1面で同時に進めるカテゴリの上限',
  capHelp: 'カテゴリが1日に散らばるのを防ぎます。',

  // problems
  pRequired: '入力してください。',
  pRange: '範囲の外です。',
  pFormat: '形式が正しくありません。',
  pOrder: '順番が正しくありません（開始より後、日付は前の日より後）。',
  pDuplicate: '重複しています。',
  pSplit: '両方の種目があるときだけ、少なくとも1面ずつ残して分けられます。',
};

export type Dict = typeof ja;
export type Key = keyof Dict;

const en: Dict = {
  appTitle: 'Court Flow',
  language: 'Language',
  online: 'Connected',
  offline: 'Not connected to the server. Waiting to reconnect.',
  version: 'Version {v}',
  untitled: '(untitled)',

  navSettings: 'Tournament',
  navEntries: 'Entries',
  navCategories: 'Categories',
  navDraw: 'Draw and brackets',
  navPrint: 'Print and export',
  later: 'This screen comes in a later stage.',

  records: 'Tournament records',
  recordsHelp: 'Each tournament has its own record file. You can open an earlier one again.',
  newTournament: 'New tournament',
  keepSettings: 'Carry over the current settings (days and times)',
  newConfirm: 'Start a new tournament. The current record stays as it is.',
  open: 'Open',
  current: 'Open now',
  started: 'Created {d}',
  close: 'Close',
  skippedWarn: '{n} line(s) of the record could not be read. Please check the contents.',

  save: 'Save',
  saved: 'Saved',
  discard: 'Discard changes',
  unsaved: 'You have unsaved changes',
  stale: 'Someone changed this in another window first, so it was not saved. The latest version is shown; please enter your change again.',
  remoteChanged: 'This was changed in another window. Saving will replace it with what is on this screen.',
  saveFailed: 'Could not save.',
  diskFailed: 'The server could not be reached or the record could not be written. Press again.',
  fixFirst: 'Fix the items in red, then save.',

  secTournament: 'Tournament',
  name: 'Name',
  venue: 'Venue',

  secShape: 'Events and format',
  events: 'Events',
  eventsK: 'Kyorugi only',
  eventsP: 'Poomsae only',
  eventsKP: 'Both',
  order: 'Order when both',
  orderPoomsaeFirst: 'Poomsae then kyorugi, venue-wide',
  orderCourtByCourt: 'Poomsae then kyorugi, court by court',
  orderParallel: 'Mixed, in parallel',
  thirdPlace: 'Third-place bout',
  thirdPlaceOff: 'None (two bronzes)',
  thirdPlaceOn: 'Yes (separates 3rd and 4th)',
  resultEntry: 'Results are entered at',
  resultCourt: 'Each court',
  resultHq: 'Headquarters',
  resultBoth: 'Both',
  mainFinals: 'Hold the finals together on a main court',
  mainFinalsFrom: 'Finals from',
  publicNames: "Show competitors' names on the public page outside the venue",
  publicNamesHelp: 'If hidden, people search by club and bout number. Screens inside the venue always show names.',
  ageBase: 'Age is counted on',
  ageEventDay: 'The day of the tournament',
  ageYearEnd: '31 December of that year',

  secDays: 'Days and courts',
  daysHelp: 'Add days for a tournament over several days. Categories are assigned to days, and each day gets its own timetable.',
  day: 'Day {n}',
  date: 'Date',
  courts: 'Courts',
  split: 'Court use',
  splitShared: 'All courts for both',
  splitFixed: '{p} poomsae + {k} kyorugi',
  start: 'Start',
  endTarget: 'Aim to finish by',
  lunch: 'Lunch',
  lunchNone: 'None',
  minutes: '{n} min',
  addDay: 'Add a day',
  removeDay: 'Remove this day',

  secTimes: 'Times',
  timesHelp: 'Used for the timetable estimate. Categories can override them (later stage).',
  bout: 'One kyorugi bout',
  rounds: 'Rounds',
  roundSec: 'Round',
  breakSec: 'Break between rounds',
  slackPct: 'Expected stoppages',
  slackHelp: 'Protector faults, referee time-outs, injuries — as a share of the fighting time.',
  changeSec: 'Change-over',
  boutEstimate: 'One bout takes about {t}',
  poomsaeSec: 'One poomsae competitor (or pair/team)',
  poomsaeHelp: 'Both poomsae, the scoring, and the change-over.',
  restMin: "Competitor's rest (to their next bout in the same event)",
  crossMin: 'Gap between events (poomsae → kyorugi)',
  switchMin: 'Turning a court over (poomsae → kyorugi)',
  cap: 'Most categories in progress on one court',
  capHelp: 'Keeps a category from spreading across the day.',

  pRequired: 'Required.',
  pRange: 'Out of range.',
  pFormat: 'Not in the right format.',
  pOrder: 'Out of order (after the start; dates after the day before).',
  pDuplicate: 'Duplicate.',
  pSplit: 'Only with both events, leaving at least one court of each kind.',
};

export type Lang = 'ja' | 'en';
export const DICTS: Record<Lang, Dict> = { ja, en };
export const LANG_NAMES: Record<Lang, string> = { ja: '日本語', en: 'English' };

const KEY = 'court-flow-lang';
const initial = (): Lang => {
  const saved = localStorage.getItem(KEY);
  return saved === 'en' || saved === 'ja' ? saved : 'ja';
};

export type T = (k: Key, vars?: Record<string, string | number>) => string;

export function useLang() {
  const [lang, setLang] = useState<Lang>(initial);
  useEffect(() => { localStorage.setItem(KEY, lang); document.documentElement.lang = lang; }, [lang]);
  const t: T = (k, vars) => {
    let s = DICTS[lang][k] as string;
    if (vars) for (const [n, v] of Object.entries(vars)) s = s.replaceAll(`{${n}}`, String(v));
    return s;
  };
  return { lang, setLang, t };
}

/** m:ss for seconds. */
export const mss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
