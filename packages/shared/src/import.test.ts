import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ageOn, duplicateGroups, isRealDate, blankAthlete } from './entries.ts';
import { guessMapping, learnMapping, parseCsv, planImport, readDate, readEvents, readFlag, readRows, readSex, readWeight } from './import.ts';
import { apply, check, initialState } from './state.ts';

let n = 0;
const id = () => `x${++n}`;

test('csv: quotes, doubled quotes, CRLF, BOM, tabs, blank lines', () => {
  assert.deepEqual(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n\r\n1,2'), [['a', 'b'], ['x, y', 'say "hi"'], ['1', '2']]);
  assert.deepEqual(parseCsv('a\tb\nc\td\n'), [['a', 'b'], ['c', 'd']]);
  assert.deepEqual(parseCsv('"line\nbreak",z'), [['line\nbreak', 'z']]);
});

test('dates: western, 和暦, compact, Excel serial; impossible dates refused', () => {
  assert.equal(readDate('2012/4/5'), '2012-04-05');
  assert.equal(readDate('２０１２年４月５日'), '2012-04-05');
  assert.equal(readDate('H24.4.5'), '2012-04-05');
  assert.equal(readDate('平成24年4月5日'), '2012-04-05');
  assert.equal(readDate('令和元年5月1日'), '2019-05-01');
  assert.equal(readDate('20120405'), '2012-04-05');
  assert.equal(readDate('41004'), '2012-04-05');
  assert.equal(readDate(''), '');
  assert.equal(readDate('2012/2/30'), null);
  assert.equal(readDate('soon'), null);
  assert.equal(isRealDate('2024-02-29'), true);
  assert.equal(isRealDate('2023-02-29'), false);
});

test('age on a day, before and after the birthday', () => {
  assert.equal(ageOn('2012-04-05', '2026-04-04'), 13);
  assert.equal(ageOn('2012-04-05', '2026-04-05'), 14);
  assert.equal(ageOn('', '2026-04-05'), null);
});

test('sex, weight, yes/no, events', () => {
  assert.equal(readSex('男子'), 'M');
  assert.equal(readSex('Ｆ'), 'F');
  assert.equal(readSex(''), '');
  assert.equal(readSex('?'), null);
  assert.equal(readWeight('４５．２ｋｇ'), 45.2);
  assert.equal(readWeight(''), null);
  assert.ok(Number.isNaN(readWeight('heavy')));
  assert.equal(readFlag('○'), true);
  assert.equal(readFlag('×'), false);
  assert.equal(readFlag(''), false);
  assert.deepEqual(readEvents('両方'), { K: true, P: true });
  assert.deepEqual(readEvents('キョルギ・プムセ'), { K: true, P: true });
  assert.deepEqual(readEvents('K・P'), { K: true, P: true });
  assert.deepEqual(readEvents('プムセ'), { K: false, P: true });
  assert.equal(readEvents('maybe'), null);
});

test('headings are guessed, longest synonym first, one column per field', () => {
  const h = ['No.', '氏名', 'フリガナ', '性別', '生年月日', '所属道場', '体重(kg)', 'キョルギ階級', 'プムセ', '備考'];
  const m = guessMapping(h);
  assert.deepEqual(Object.entries(m).map(([i, f]) => `${h[+i]}=${f}`), [
    '氏名=name', 'フリガナ=kana', '性別=sex', '生年月日=birth', '所属道場=club', '体重(kg)=weight', 'キョルギ階級=kyorugiCategory', 'プムセ=poomsae', '備考=note',
  ]);
  // A heading the organiser mapped before is remembered.
  const learned = learnMapping(['選手コード'], { 0: 'note' });
  assert.equal(guessMapping(['選手コード'], learned)[0], 'note');
});

test('rows become athletes and entries; pairs and teams are grouped; duplicates are left out', () => {
  const rows = [
    ['姓', '名', '性別', '生年月日', '所属', '種目', 'プムセ区分', 'ペア名'],
    ['山田', '太郎', '男', '2012/4/5', 'A道場', '両方', '個人', ''],
    ['佐藤', '花子', '女', 'H25.1.2', 'A道場', 'プムセ', 'ペア', 'Aペア'],
    ['鈴木', '一郎', '男', '2013/3/3', 'A道場', 'プムセ', 'ペア', 'Aペア'],
    ['山田', '太郎', '男', '2012/4/5', 'A道場', '両方', '', ''],
    ['高橋', '次郎', '?', '2012/13/1', 'B道場', 'たぶん', '', ''],
    ['', '', '', '', '', '', '', ''],
  ];
  const m = guessMapping(rows[0]);
  const parsed = readRows(rows, 0, m, id);
  assert.equal(parsed.length, 5);
  assert.equal(parsed[0].athlete.name, '山田 太郎');
  assert.deepEqual(parsed[4].problems.sort(), ['birth', 'events', 'sex']);
  const plan = planImport(parsed, [], id);
  assert.equal(plan.athletes.length, 4);
  assert.equal(plan.skippedRepeat.length, 1);
  const kinds = plan.entries.map(e => `${e.event}:${e.type}:${e.athleteIds.length}`).sort();
  assert.deepEqual(kinds, ['K:single:1', 'P:pair:2', 'P:single:1']);
  // Importing the same sheet again adds nobody.
  const again = planImport(readRows(rows, 0, m, id), plan.athletes, id);
  assert.equal(again.athletes.length, 0);
  assert.equal(again.skippedExisting.length, 5);   // the repeated row too
  // And the plan is accepted as one action.
  const s = initialState();
  const a = { t: 'import' as const, source: 'test.csv', athletes: plan.athletes, entries: plan.entries };
  assert.equal(check(s, a), null);
  const s2 = apply(s, a);
  assert.equal(s2.athletes.length, 4);
  // The same ids twice are refused.
  assert.equal(check(s2, a)?.code, 'invalid');
});

test('a pair missing a member is reported, not made', () => {
  const rows = [['氏名', '種目', '区分', 'ペア名'], ['A', 'プムセ', 'ペア', 'P1'], ['B', 'プムセ', '団体', 'T1'], ['C', 'プムセ', '団体', 'T1']];
  const plan = planImport(readRows(rows, 0, guessMapping(rows[0]), id), [], id);
  assert.deepEqual(plan.badGroups.map(g => `${g.type}:${g.label}:${g.lines.length}`).sort(), ['pair:P1:1', 'team:T1:2']);
  assert.equal(plan.entries.length, 0);
});

test('entries: one single per event per person; kyorugi only singles; removal keeps groups', () => {
  let s = initialState();
  const a = { ...blankAthlete('a1'), name: 'A' }, b = { ...blankAthlete('b1'), name: 'B' };
  s = apply(s, { t: 'athlete', athlete: a });
  s = apply(s, { t: 'athlete', athlete: b });
  const e1 = { id: 'e1', event: 'K' as const, type: 'single' as const, athleteIds: ['a1'], label: '', categoryHint: '', withdrawn: false };
  s = apply(s, { t: 'entry', entry: e1 });
  assert.equal(check(s, { t: 'entry', entry: { ...e1, id: 'e2' } })?.code, 'invalid');
  assert.equal(check(s, { t: 'entry', entry: { ...e1, id: 'e3', type: 'pair', athleteIds: ['a1', 'b1'] } })?.code, 'invalid');
  const pair = { ...e1, id: 'e4', event: 'P' as const, type: 'pair' as const, athleteIds: ['a1', 'b1'] };
  assert.equal(check(s, { t: 'entry', entry: pair }), null);
  s = apply(s, { t: 'entry', entry: pair });
  s = apply(s, { t: 'athleteRemoved', id: 'a1' });
  assert.deepEqual(s.entries.map(e => `${e.id}:${e.athleteIds.join('+')}`), ['e4:b1']);
  s = apply(s, { t: 'withdrawn', entryId: 'e4', withdrawn: true });
  assert.equal(s.entries[0].withdrawn, true);
});

test('duplicate groups by name and birth, ignoring spaces and width', () => {
  const g = duplicateGroups([
    { ...blankAthlete('1'), name: '山田 太郎', birth: '2012-04-05' },
    { ...blankAthlete('2'), name: '山田　太郎', birth: '2012-04-05' },
    { ...blankAthlete('3'), name: '山田 太郎', birth: '2012-04-06' },
  ]);
  assert.deepEqual(g, [['1', '2']]);
});
