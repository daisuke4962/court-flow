import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankAthlete, type Athlete, type Entry } from './entries.ts';
import {
  autoAssign, blankCategory, checkCategory, makeSeries, mergeTarget, normalizeGrade, place, rankLabel, rankOrdinal, readWeights,
  widen, WT_TABLES, type Category,
} from './categories.ts';
import { apply, check, initialState } from './state.ts';
import { defaultDay } from './settings.ts';

let n = 0;
const id = () => `c${++n}`;
const words = { M: '男子', F: '女子', X: '' };

test('grades as people write them', () => {
  assert.equal(normalizeGrade('小学3年'), '小3');
  assert.equal(normalizeGrade('小３'), '小3');
  assert.equal(normalizeGrade('中学1年生'), '中1');
  assert.equal(normalizeGrade('高校2年'), '高2');
  assert.equal(normalizeGrade('年長さん'), '年長');
  assert.equal(normalizeGrade('大学生'), '一般');
  assert.equal(normalizeGrade('3年'), '');
});

test('ranks compare from 10級 up to 9段; poom counts as dan', () => {
  assert.equal(rankOrdinal('10級'), 0);
  assert.equal(rankOrdinal('１級'), 9);
  assert.equal(rankOrdinal('初段'), 10);
  assert.equal(rankOrdinal('2品'), 11);
  assert.equal(rankOrdinal('3 dan'), 12);
  assert.equal(rankOrdinal('黒帯'), null);
  assert.equal(rankLabel(0), '10級');
  assert.equal(rankLabel(10), '初段');
  assert.equal(rankLabel(12), '3段');
});

test('a WT cadet series: one category per weight plus the open top', () => {
  const t = WT_TABLES[0];
  const cats = makeSeries({ event: 'K', type: 'single', sexes: ['M'], ageMin: t.ageMin, ageMax: t.ageMax, grades: [], rankMin: null, rankMax: null,
    weights: t.M, prefix: 'カデット', format: 'bracket', dayId: '' }, id, words);
  assert.equal(cats.length, 10);
  assert.equal(cats[0].name, 'カデット男子 -33kg');
  assert.deepEqual([cats[0].weightOver, cats[0].weightUpTo], [null, 33]);
  assert.deepEqual([cats[1].weightOver, cats[1].weightUpTo], [33, 37]);
  assert.equal(cats[9].name, 'カデット男子 +65kg');
  assert.deepEqual([cats[9].weightOver, cats[9].weightUpTo], [65, null]);
  assert.deepEqual(readWeights('-25, -30 ３５kg'), [25, 30, 35]);
  assert.equal(readWeights('25, heavy'), null);
});

test('placing: the named category first, then conditions; ties and misses are reported', () => {
  const cats = makeSeries({ event: 'K', type: 'single', sexes: ['M', 'F'], ageMin: 9, ageMax: 11, grades: [], rankMin: null, rankMax: null,
    weights: [30, 35], prefix: '小学生', format: 'bracket', dayId: '' }, id, words);
  const athletes = new Map<string, Athlete>([
    ['a', { ...blankAthlete('a'), name: 'A', sex: 'M', birth: '2016-05-01', weight: 32 }],
    ['b', { ...blankAthlete('b'), name: 'B', sex: 'F', birth: '2016-05-01', weight: null }],
    ['c', { ...blankAthlete('c'), name: 'C', sex: 'M', birth: '2012-05-01', weight: 30 }],
  ]);
  const e = (eid: string, aid: string, hint = ''): Entry => ({ id: eid, event: 'K', type: 'single', athleteIds: [aid], label: '', categoryHint: hint, withdrawn: false });
  const on = '2026-06-01';
  assert.deepEqual(place(e('1', 'a'), cats, athletes, on), { kind: 'fits', categoryId: cats[1].id });
  assert.equal(place(e('2', 'b'), cats, athletes, on).kind, 'none');
  assert.equal((place(e('2', 'b'), cats, athletes, on) as { nearest: { misfit: string } }).nearest.misfit, 'noWeight');
  assert.equal((place(e('3', 'c'), cats, athletes, on) as { nearest: { misfit: string } }).nearest.misfit, 'age');
  // The sheet named a category: that wins, written with other spacing or width.
  assert.deepEqual(place(e('4', 'c', '小学生男子　-30kg'), cats, athletes, on), { kind: 'named', categoryId: cats[0].id });
  // Two overlapping categories: not decided automatically.
  const open = { ...blankCategory('open'), name: '男子オープン', sex: 'M' as const };
  assert.equal(place(e('1', 'a'), [...cats, open], athletes, on).kind, 'several');
  // The automatic sort adds only the clear ones and leaves placed entries alone.
  const adds = autoAssign([e('1', 'a'), e('2', 'b'), e('4', 'c', '小学生男子 -30kg')], cats, athletes, on, { 4: 'x' });
  assert.deepEqual(adds, [['1', cats[1].id]]);
});

test('a pair fits only if both members do', () => {
  const cat: Category = { ...blankCategory('p', 'P'), name: 'ペア 中学生', type: 'pair', grades: ['中1', '中2', '中3'] };
  const athletes = new Map<string, Athlete>([
    ['a', { ...blankAthlete('a'), name: 'A', grade: '中学2年' }],
    ['b', { ...blankAthlete('b'), name: 'B', grade: '小6' }],
    ['c', { ...blankAthlete('c'), name: 'C', grade: '中1' }],
  ]);
  const pair = (x: string, y: string): Entry => ({ id: x + y, event: 'P', type: 'pair', athleteIds: [x, y], label: '', categoryHint: '', withdrawn: false });
  assert.equal(place(pair('a', 'c'), [cat], athletes, '2026-06-01').kind, 'fits');
  assert.equal(place(pair('a', 'b'), [cat], athletes, '2026-06-01').kind, 'none');
});

test('merge target: the next heavier band of the same group, else the next lighter', () => {
  const cats = makeSeries({ event: 'K', type: 'single', sexes: ['M'], ageMin: 9, ageMax: 11, grades: [], rankMin: null, rankMax: null,
    weights: [30, 35, 40], prefix: '', format: 'bracket', dayId: '' }, id, words);
  assert.equal(mergeTarget(cats[0], cats)?.id, cats[1].id);
  assert.equal(mergeTarget(cats[3], cats)?.id, cats[2].id);
  const other = makeSeries({ event: 'K', type: 'single', sexes: ['F'], ageMin: 9, ageMax: 11, grades: [], rankMin: null, rankMax: null,
    weights: [30], prefix: '', format: 'bracket', dayId: '' }, id, words);
  assert.equal(mergeTarget(other[0], [...cats, ...other])?.id, other[1].id);
});

test('category checks: unique names, sensible ranges, kyorugi only singles, a real day', () => {
  const a = { ...blankCategory('a'), name: '男子 -30kg', weightUpTo: 30 };
  assert.deepEqual(checkCategory(a, [], [defaultDay()]), []);
  assert.deepEqual(checkCategory({ ...a, id: 'b', name: '男子-30KG' }, [a], [defaultDay()]), ['nameTaken']);
  assert.deepEqual(checkCategory({ ...a, weightOver: 30 }, [], [defaultDay()]), ['weight']);
  assert.deepEqual(checkCategory({ ...a, type: 'pair' }, [], [defaultDay()]), ['event']);
  assert.deepEqual(checkCategory({ ...a, dayId: 'nope' }, [], [defaultDay()]), ['day']);
  assert.deepEqual(checkCategory({ ...a, ageMin: 12, ageMax: 9 }, [], [defaultDay()]), ['age']);
});

test('assign, merge, and assignments kept true when entries or categories go', () => {
  let s = initialState();
  s = apply(s, { t: 'athlete', athlete: { ...blankAthlete('a'), name: 'A' } });
  s = apply(s, { t: 'athlete', athlete: { ...blankAthlete('b'), name: 'B' } });
  const ek = { id: 'ek', event: 'K' as const, type: 'single' as const, athleteIds: ['a'], label: '', categoryHint: '', withdrawn: false };
  const ep = { ...ek, id: 'ep', event: 'P' as const };
  s = apply(s, { t: 'entry', entry: ek });
  s = apply(s, { t: 'entry', entry: ep });
  const k1 = { ...blankCategory('k1'), name: 'K1' }, k2 = { ...blankCategory('k2'), name: 'K2' }, p1 = { ...blankCategory('p1', 'P'), name: 'P1' };
  s = apply(s, { t: 'categoriesAdded', categories: [k1, k2, p1] });
  assert.equal(check(s, { t: 'assign', changes: [['ek', 'p1']] })?.code, 'invalid');
  s = apply(s, { t: 'assign', changes: [['ek', 'k1'], ['ep', 'p1']] });
  s = apply(s, { t: 'merge', from: 'k1', into: 'k2' });
  assert.deepEqual(s.assigned, { ek: 'k2', ep: 'p1' });
  assert.deepEqual(s.categories.map(c => c.id), ['k2', 'p1']);
  s = apply(s, { t: 'categoryMoved', id: 'p1', to: 0 });
  assert.deepEqual(s.categories.map(c => c.id), ['p1', 'k2']);
  s = apply(s, { t: 'categoryRemoved', id: 'p1' });
  assert.deepEqual(s.assigned, { ek: 'k2' });
  s = apply(s, { t: 'athleteRemoved', id: 'a' });
  assert.deepEqual(s.assigned, {});
  // A category on a removed day falls back to the first day.
  s = apply(s, { t: 'days', days: [defaultDay('d1'), defaultDay('d2')] });
  s = apply(s, { t: 'category', category: { ...k2, dayId: 'd2' } });
  s = apply(s, { t: 'days', days: [defaultDay('d1')] });
  assert.equal(s.categories[0].dayId, '');
});

test('a missing sex or school year is told apart from a wrong one', () => {
  const cat: Category = { ...blankCategory('k'), name: '小学生男子', sex: 'M', grades: ['小5', '小6'] };
  const a = (sex: '' | 'M' | 'F', grade: string): Athlete => ({ ...blankAthlete('a'), name: 'A', sex, grade });
  const e: Entry = { id: 'e', event: 'K', type: 'single', athleteIds: ['a'], label: '', categoryHint: '', withdrawn: false };
  const why = (x: Athlete) => (place(e, [cat], new Map([['a', x]]), '2026-06-01') as { nearest: { misfit: string } }).nearest.misfit;
  assert.equal(why(a('', '小5')), 'noSex');
  assert.equal(why(a('F', '小5')), 'sex');
  assert.equal(why(a('M', '')), 'noGrade');
  assert.equal(why(a('M', '中1')), 'grade');
});

test('a category without conditions takes what fits nothing else', () => {
  const pairs: Category = { ...blankCategory('p', 'P'), name: 'ペア', type: 'pair' };
  const kids: Category = { ...blankCategory('k', 'P'), name: 'ペア 小学生', type: 'pair', grades: ['小5', '小6'] };
  const athletes = new Map<string, Athlete>([
    ['a', { ...blankAthlete('a'), name: 'A', grade: '小5' }], ['b', { ...blankAthlete('b'), name: 'B', grade: '小6' }],
    ['c', { ...blankAthlete('c'), name: 'C', grade: '中1' }],
  ]);
  const pair = (x: string, y: string): Entry => ({ id: x + y, event: 'P', type: 'pair', athleteIds: [x, y], label: '', categoryHint: '', withdrawn: false });
  assert.deepEqual(place(pair('a', 'b'), [pairs, kids], athletes, '2026-06-01'), { kind: 'fits', categoryId: 'k' });
  assert.deepEqual(place(pair('a', 'c'), [pairs, kids], athletes, '2026-06-01'), { kind: 'fits', categoryId: 'p' });
  assert.equal(place(pair('a', 'c'), [pairs, { ...pairs, id: 'p2', name: 'ペア2' }], athletes, '2026-06-01').kind, 'several');
});

test('a merge widens the target to take both, and renames a weight band', () => {
  const cats = makeSeries({ event: 'K', type: 'single', sexes: ['M'], ageMin: 9, ageMax: 11, grades: ['小5'], rankMin: null, rankMax: null,
    weights: [30, 40], prefix: '小学生', format: 'bracket', dayId: '' }, id, words);
  const [w30, w40, over40] = cats;
  const a = widen(over40, w40, cats);
  assert.equal(a.name, '小学生男子 +30kg');
  assert.deepEqual([a.weightOver, a.weightUpTo], [30, null]);
  const b = widen(w40, w30, cats);
  assert.equal(b.name, '小学生男子 -40kg');
  assert.deepEqual([b.weightOver, b.weightUpTo], [null, 40]);
  // Other conditions: the wider of each; a missing limit wins.
  const older = { ...w30, id: 'o', name: '別', ageMin: 12, ageMax: 14, grades: [], sex: 'F' as const };
  const c = widen(w30, older, [...cats, older]);
  assert.deepEqual([c.ageMin, c.ageMax, c.grades, c.sex, c.name], [9, 14, [], 'X', '小学生男子 -30kg']);
  // The merge carries the widened category, so a replay gives the same.
  let s = initialState();
  s = apply(s, { t: 'categoriesAdded', categories: cats });
  s = apply(s, { t: 'merge', from: w40.id, into: over40.id, category: a });
  assert.deepEqual(s.categories.map(x => x.name), ['小学生男子 -30kg', '小学生男子 +30kg']);
  assert.equal(check(s, { t: 'merge', from: w30.id, into: a.id, category: { ...a, id: w30.id } })?.code, 'invalid');
});

test('poomsae may be ranked by score, a bracket or a round robin; kyorugi not by score', () => {
  const p = { ...blankCategory('p', 'P'), name: 'プムセ' };
  assert.equal(p.format, 'score');
  assert.deepEqual(checkCategory(p, [], [defaultDay()]), []);
  assert.deepEqual(checkCategory({ ...p, format: 'roundRobin' }, [], [defaultDay()]), []);
  assert.deepEqual(checkCategory({ ...blankCategory('k'), name: 'K', format: 'score' }, [], [defaultDay()]), ['format']);
});
