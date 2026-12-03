import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certPreset, checkCertificate, dateText, fillText, kanjiNumber, onPaper, placeText } from './certificate.ts';
import { apply, check, initialState } from './state.ts';

test('kanji numbers as written down the page', () => {
  assert.deepEqual([1, 10, 12, 20, 31, 99].map(kanjiNumber), ['一', '十', '十二', '二十', '三十一', '九十九']);
  assert.equal(kanjiNumber(2026), '二〇二六');
});

test('places in each language and style', () => {
  const ja = { lang: 'ja' as const, placeStyle: 'number' as const };
  assert.equal(placeText(1, ja, true), '第一位');
  assert.equal(placeText(3, ja, false), '第3位');
  assert.equal(placeText(1, { ...ja, placeStyle: 'word' }, true), '優勝');
  assert.equal(placeText(2, { ...ja, placeStyle: 'word' }, true), '準優勝');
  assert.equal(placeText(3, { ...ja, placeStyle: 'word' }, true), '第三位');
  const en = { lang: 'en' as const, placeStyle: 'number' as const };
  assert.deepEqual([1, 2, 3].map(p => placeText(p, en, false)), ['1st Place', '2nd Place', '3rd Place']);
  assert.equal(placeText(1, { ...en, placeStyle: 'word' }, false), 'Champion');
});

test('dates: era or western year, kanji down the page, English', () => {
  const w = { lang: 'ja' as const, era: 'wareki' as const };
  assert.equal(dateText('2026-12-04', w, false), '令和8年12月4日');
  assert.equal(dateText('2026-12-04', w, true), '令和八年十二月四日');
  assert.equal(dateText('2019-05-01', w, true), '令和元年五月一日');
  assert.equal(dateText('2019-04-30', w, false), '平成31年4月30日');
  assert.equal(dateText('2026-12-04', { lang: 'ja', era: 'seireki' }, true), '二〇二六年十二月四日');
  assert.equal(dateText('2026-12-04', { lang: 'ja', era: 'seireki' }, false), '2026年12月4日');
  assert.equal(dateText('2026-12-04', { lang: 'en', era: 'wareki' }, false), 'December 4, 2026');
  assert.equal(dateText('', w, false), '');
});

test('the body text names the tournament, category and place', () => {
  assert.equal(fillText('{place} in {category} at {tournament}', { tournament: 'Open', category: 'U12', place: '1st Place' }), '1st Place in U12 at Open');
});

test('presets are valid; a bad layout is refused and a good one kept', () => {
  for (const k of ['vertical', 'horizontal'] as const) for (const l of ['ja', 'en'] as const) assert.deepEqual(checkCertificate(certPreset(k, l, true)), []);
  const l = certPreset('vertical', 'ja');
  const bad = { ...l, upTo: 4, fields: { ...l.fields, name: { ...l.fields.name, size: 0 } } };
  assert.deepEqual(checkCertificate(bad), ['upTo', 'fields.name']);
  const s = initialState();
  assert.equal(check(s, { t: 'certificate', layout: bad })?.code, 'invalid');
  assert.equal(check(s, { t: 'certificate', layout: l }), null);
  assert.deepEqual(apply(s, { t: 'certificate', layout: l }).certificate, l);
});

test('moving to a bigger paper moves and grows the boxes with it', () => {
  const l = certPreset('vertical', 'ja');
  const a3 = onPaper(l, 'A3', false);
  assert.equal(a3.fields.name.x, Math.round(84 * 297 / 210 * 2) / 2);
  assert.ok(a3.fields.name.size > l.fields.name.size);
  assert.deepEqual(checkCertificate(a3), []);
});
