// Certificates, printed onto the organiser's own paper (only the winner's details) or onto plain paper
// (the whole certificate, with a title and a frame). The layout is set on this page: each detail is a
// box placed in millimetres, found by printing a page with a scale, holding it against the paper, and
// reading where each box should go. The boxes can also be dragged on the screen.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  CERT_FIELDS, certPreset, checkCertificate, dateText, entryName, fillText, onPaper, paperSize, placeText, safeFileName,
  type Action, type Category, type CertField, type CertFieldKey, type CertLayout, type Paper,
} from '@court-flow/shared';
import type { Key, T } from '../src/i18n.ts';
import { Seg } from './CategoryDialog.tsx';
import { winners } from './ResultSheets.tsx';
import { clubText, dateOf, type SheetContext } from './Sheets.tsx';

export interface CertItem { key: string; cat: Category; place: number; name: string; club: string; date: string }

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** The layout in use: the one saved with the tournament, else a starting one in the page's language. */
export function certLayoutOf(x: SheetContext): CertLayout {
  if (x.s.certificate) return x.s.certificate;
  const en = document.documentElement.lang === 'en';
  return certPreset(en ? 'horizontal' : 'vertical', en ? 'en' : 'ja');
}

/** The date written on a category's certificates: the layout's own, else the category's day, else today. */
export const certDate = (L: CertLayout, c: Category, x: SheetContext) => L.date || dateOf(c, x.s) || today();

/** One certificate per prize place (per member of a pair or team, if the layout says so). */
export function certItems(x: SheetContext, cats: Category[], L: CertLayout): CertItem[] {
  const out: CertItem[] = [];
  for (const c of cats) {
    for (const w of winners(x, c)) {
      if (!w.e || w.place > L.upTo) continue;
      const e = w.e;
      const date = certDate(L, c, x);
      if (L.members === 'each' && e.athleteIds.length > 1) {
        for (const id of e.athleteIds) {
          const a = x.athletes.get(id);
          if (a) out.push({ key: `${c.id}|${e.id}|${id}`, cat: c, place: w.place, name: a.name, club: a.club, date });
        }
      } else out.push({ key: `${c.id}|${e.id}`, cat: c, place: w.place, name: entryName(e, x.athletes), club: clubText(e, x.athletes), date });
    }
  }
  return out;
}

function values(L: CertLayout, it: CertItem, tournament: string): Record<CertFieldKey, string> {
  const place = (v: boolean) => placeText(it.place, L, v);
  const sp = L.lang === 'ja' ? '　' : ' ';
  return {
    title: L.title,
    place: place(L.fields.place.vertical),
    category: it.cat.name,
    name: L.suffix ? `${it.name}${sp}${L.suffix}` : it.name,
    club: it.club,
    body: fillText(L.body, { tournament, category: it.cat.name, place: place(L.fields.body.vertical) }),
    date: dateText(it.date, L, L.fields.date.vertical),
    tournament,
    signer: L.signer,
  };
}

/** One detail in its box, made smaller when it does not fit. */
function Field({ f, text, wrap, label, onDown }: { f: CertField; text: string; wrap: boolean; label?: string; onDown?: (e: React.PointerEvent) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const span = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const b = box.current, s = span.current;
    if (!b || !s) return;
    let size = f.size;
    s.style.fontSize = `${size}pt`;
    for (let i = 0; i < 40 && size > 4 && (s.offsetWidth > b.clientWidth + 0.5 || s.offsetHeight > b.clientHeight + 0.5); i++) {
      size *= 0.93;
      s.style.fontSize = `${size}pt`;
    }
  });
  return (
    <div ref={box} className={`certf a-${f.align}${f.vertical ? ' v' : ''}${wrap ? ' wrap' : ''}${label ? ' test' : ''}`} onPointerDown={onDown}
      style={{ left: `${f.x}mm`, top: `${f.y}mm`, width: `${f.w}mm`, height: `${f.h}mm` }}>
      {label && <i className="certlabel">{label}</i>}
      <span ref={span}>{text}</span>
    </div>
  );
}

/** A scale in millimetres over the whole paper: a line every 5 mm, numbered every 10. */
function Scale({ w, h }: { w: number; h: number }) {
  const xs = Array.from({ length: Math.floor(w / 5) + 1 }, (_, i) => i * 5);
  const ys = Array.from({ length: Math.floor(h / 5) + 1 }, (_, i) => i * 5);
  const stroke = (v: number) => (v % 50 === 0 ? ['#555', 0.3] : v % 10 === 0 ? ['#999', 0.18] : ['#ccc', 0.1]) as [string, number];
  return (
    <svg className="certscale" viewBox={`0 0 ${w} ${h}`} style={{ width: `${w}mm`, height: `${h}mm` }}>
      {xs.map(v => { const [c, s] = stroke(v); return <line key={`x${v}`} x1={v} y1={0} x2={v} y2={h} stroke={c} strokeWidth={s} />; })}
      {ys.map(v => { const [c, s] = stroke(v); return <line key={`y${v}`} x1={0} y1={v} x2={w} y2={v} stroke={c} strokeWidth={s} />; })}
      {/* Numbers along the top and left edges, and along every 50 mm line so they can be read anywhere. */}
      {xs.filter(v => v % 10 === 0 && v > 0).flatMap(v => ys.filter(y => y % 50 === 0).map(y => (
        <text key={`tx${v}-${y}`} x={v + 0.6} y={y + 3} fontSize={2.6} fill="#333">{v}</text>
      )))}
      {ys.filter(v => v % 10 === 0 && v > 0).flatMap(v => xs.filter(x => x % 50 === 0).map(x => (
        <text key={`ty${v}-${x}`} x={x + 0.6} y={v - 0.6} fontSize={2.6} fill="#a33">{v}</text>
      )))}
    </svg>
  );
}

function CertPage({ L, vals, test, bg, labels, onDown, pageRef }: {
  L: CertLayout; vals: Record<CertFieldKey, string>; test?: boolean; bg?: string | null;
  labels?: Record<CertFieldKey, string>; onDown?: (k: CertFieldKey, e: React.PointerEvent) => void; pageRef?: React.Ref<HTMLElement>;
}) {
  const [w, h] = paperSize(L);
  return (
    <section ref={pageRef} className={`certpage ${L.font}`} lang={L.lang} style={{ width: `${w}mm`, height: `${h}mm` }}>
      {bg && <img className="certbg noprint" src={bg} alt="" />}
      <div className="certlayer" style={{ transform: `translate(${L.dx}mm, ${L.dy}mm)` }}>
        {test && <Scale w={w} h={h} />}
        {L.frame && <div className="certframe" />}
        {CERT_FIELDS.filter(k => L.fields[k].on).map(k => (
          <Field key={k} f={L.fields[k]} text={vals[k]} wrap={k === 'body'} label={labels?.[k]} onDown={onDown ? e => onDown(k, e) : undefined} />
        ))}
      </div>
    </section>
  );
}

/** Categories' certificates as pages with the saved layout, for printing from elsewhere (the awards page). */
export function CertSheets({ x, cats }: { x: SheetContext; cats: Category[] }) {
  const L = certLayoutOf(x);
  const [pw, ph] = paperSize(L);
  return (
    <>
      <style>{`@page{size:${pw}mm ${ph}mm;margin:0}`}</style>
      <div className="printroot certroot">
        {certItems(x, cats, L).map(it => <CertPage key={it.key} L={L} vals={values(L, it, x.s.settings.name)} />)}
      </div>
    </>
  );
}

const FIELD_KEY: Record<CertFieldKey, Key> = {
  title: 'certFTitle', place: 'certFPlace', category: 'certFCategory', name: 'certFName', club: 'certFClub',
  body: 'certFBody', date: 'certFDate', tournament: 'certFTournament', signer: 'certFSigner',
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The certificates part of the print page: the layout's settings (kept as a draft until saved) and the
 * pages, either the certificates themselves or one test page with a scale.
 */
export function CertPrint({ x, cats, act, onDirty }: { x: SheetContext; cats: Category[]; act: (...a: Action[]) => Promise<void>; onDirty: (d: boolean) => void }) {
  const { t, s } = x;
  const saved = s.certificate;
  const [L, setLRaw] = useState<CertLayout>(() => certLayoutOf(x));
  const [touched, setTouched] = useState(false);
  const [view, setView] = useState<'certs' | 'test'>('certs');
  const [bg, setBg] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = touched && !same(L, saved);
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  const setL = (l: CertLayout) => { setLRaw(l); setTouched(true); setMsg(null); };
  const setF = (k: CertFieldKey, p: Partial<CertField>) => setL({ ...L, fields: { ...L.fields, [k]: { ...L.fields[k], ...p } } });
  const problems = checkCertificate(L);

  const items = certItems(x, cats, L);
  const notDone = cats.filter(c => !winners(x, c).length);
  const tournament = s.settings.name;
  const sample: CertItem = items[0] ?? { key: 'sample', cat: cats[0] ?? { name: t('certSampleCategory') } as Category, place: 1, name: t('certSampleName'), club: t('certSampleClub'), date: L.date || today() };
  const labels = Object.fromEntries(CERT_FIELDS.map(k => [k, t(FIELD_KEY[k])])) as Record<CertFieldKey, string>;

  // Dragging a box on the test page moves it, in half millimetres.
  const page = useRef<HTMLElement>(null);
  const drag = useRef<{ k: CertFieldKey; px: number; py: number; x: number; y: number; scale: number } | null>(null);
  const onDown = (k: CertFieldKey, e: React.PointerEvent) => {
    const el = page.current;
    if (!el) return;
    e.preventDefault();
    drag.current = { k, px: e.clientX, py: e.clientY, x: L.fields[k].x, y: L.fields[k].y, scale: paperSize(L)[0] / el.getBoundingClientRect().width };
  };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const r = (v: number) => Math.round(v * 2) / 2;
      setLRaw(l => ({ ...l, fields: { ...l.fields, [d.k]: { ...l.fields[d.k], x: r(d.x + (e.clientX - d.px) * d.scale), y: r(d.y + (e.clientY - d.py) * d.scale) } } }));
      setTouched(true);
    };
    const up = () => { drag.current = null; };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, []);

  const save = async () => {
    try { await act({ t: 'certificate', layout: L }); setTouched(false); setMsg({ ok: true, text: t('certSaved') }); } catch { setMsg({ ok: false, text: t('saveFailed') }); }
  };
  const preset = (kind: 'vertical' | 'horizontal') => {
    if (!confirm(t('certPresetConfirm'))) return;
    setL(certPreset(kind, L.lang, L.frame));
  };
  const setLang = (lang: 'ja' | 'en') => {
    // Words still as they came in the starting layout follow the language; the organiser's own stay.
    const from = certPreset('vertical', L.lang), to = certPreset('vertical', lang);
    const pick = (k: 'title' | 'body' | 'suffix') => (L[k] === from[k] ? to[k] : L[k]);
    setL({ ...L, lang, title: pick('title'), body: pick('body'), suffix: pick('suffix') });
  };
  const saveFile = () => {
    const blob = new Blob([JSON.stringify({ app: 'court-flow', kind: 'certificate', layout: L }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${safeFileName(tournament || t('untitled'))}_${t('certFileName')}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setMsg({ ok: true, text: t('savedAs', { f: a.download }) });
  };
  const loadFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const o = JSON.parse(await file.text());
      const l = (o?.layout ?? o) as CertLayout;
      const base = certPreset('vertical', l?.lang === 'en' ? 'en' : 'ja');
      const merged: CertLayout = { ...base, ...l, fields: { ...base.fields, ...(l?.fields ?? {}) } };
      if (checkCertificate(merged).length) throw new Error('bad');
      setL(merged);
      setMsg({ ok: true, text: t('certLoaded') });
    } catch { setMsg({ ok: false, text: t('certBadFile') }); }
  };
  const [pw, ph] = paperSize(L);
  const numIn = (v: number, on: (n: number) => void, step = 0.5) => (
    <input className="field tiny" type="number" step={step} value={v} onChange={e => { const n = parseFloat(e.target.value); if (Number.isFinite(n)) on(n); }} />
  );

  return (
    <>
      <style>{`@page{size:${pw}mm ${ph}mm;margin:0}`}</style>
      <div className="noprint printctl certctl">
        <p className="help">{t('certHelp')}</p>
        <div className="row">
          <Seg value={view} onChange={setView} options={[['certs', t('certViewCerts', { n: items.length })], ['test', t('certViewTest')]]} />
          <button className="btn primary" disabled={!dirty || problems.length > 0} onClick={save}>{t('certSave')}</button>
          {dirty && <button className="btn" onClick={() => { setLRaw(certLayoutOf(x)); setTouched(false); }}>{t('discard')}</button>}
          <span className="spacer" />
          <button className="btn sm" onClick={saveFile}>{t('certSaveFile')}</button>
          <label className="btn sm">{t('certLoadFile')}<input type="file" accept=".json,application/json" hidden onChange={e => { void loadFile(e.target.files?.[0]); e.target.value = ''; }} /></label>
        </div>
        {msg && <p className={`small ${msg.ok ? 'ok-text' : 'warn-text'}`}>{msg.text}</p>}
        {problems.length > 0 && <p className="small warn-text">{t('certProblems')}</p>}
        {view === 'test' && <p className="help">{t('certTestHelp')}</p>}
        {view === 'certs' && notDone.length > 0 && <p className="small muted">{t('certNotDone', { names: notDone.map(c => c.name).join('、') })}</p>}

        <div className="certgrid2">
          <div className="certcol">
            <b>{t('certPaperHead')}</b>
            <div className="row">
              <button className="btn sm" onClick={() => preset('vertical')}>{t('certPresetV')}</button>
              <button className="btn sm" onClick={() => preset('horizontal')}>{t('certPresetH')}</button>
            </div>
            <div className="row">
              <select className="field narrow" style={{ width: 'auto' }} value={L.paper} onChange={e => setL(onPaper(L, e.target.value as Paper, L.landscape))}>
                {(['A4', 'B4', 'A3'] as Paper[]).map(p => <option key={p} value={p}>{p}</option>)}
              </select>
              <Seg value={L.landscape ? 'l' : 'p'} onChange={v => setL(onPaper(L, L.paper, v === 'l'))} options={[['p', t('certPortrait')], ['l', t('certLandscape')]]} />
            </div>
            <label className="check"><input type="checkbox" checked={L.frame} onChange={e => setL({ ...L, frame: e.target.checked, fields: { ...L.fields, title: { ...L.fields.title, on: e.target.checked } } })} /> {t('certPlain')}</label>
            <div className="row">
              <span className="small muted">{t('certFont')}</span>
              <Seg value={L.font} onChange={v => setL({ ...L, font: v })} options={[['mincho', t('certMincho')], ['gothic', t('certGothic')]]} />
            </div>
            <div className="row">
              <span className="small muted">{t('certShift')}</span>
              {t('certShiftX')} {numIn(L.dx, n => setL({ ...L, dx: n }))} {t('certShiftY')} {numIn(L.dy, n => setL({ ...L, dy: n }))} mm
            </div>
            <p className="small muted">{t('certShiftHelp')}</p>
          </div>
          <div className="certcol">
            <b>{t('certWordsHead')}</b>
            <div className="row">
              <Seg value={L.lang} onChange={setLang} options={[['ja', '日本語'], ['en', 'English']]} />
              {L.lang === 'ja' && <Seg value={L.era} onChange={v => setL({ ...L, era: v })} options={[['wareki', t('certWareki')], ['seireki', t('certSeireki')]]} />}
            </div>
            <div className="row">
              <span className="small muted">{t('certPlaceStyle')}</span>
              <Seg value={L.placeStyle} onChange={v => setL({ ...L, placeStyle: v })} options={[
                ['number', `${placeText(1, { ...L, placeStyle: 'number' }, L.fields.place.vertical)}・${placeText(2, { ...L, placeStyle: 'number' }, L.fields.place.vertical)}`],
                ['word', `${placeText(1, { ...L, placeStyle: 'word' }, L.fields.place.vertical)}・${placeText(2, { ...L, placeStyle: 'word' }, L.fields.place.vertical)}`],
              ]} />
            </div>
            <div className="row">
              <span className="small muted">{t('certUpTo')}</span>
              <Seg value={String(L.upTo)} onChange={v => setL({ ...L, upTo: +v })} options={[['1', t('certUpTo1')], ['2', t('certUpTo2')], ['3', t('certUpTo3')]]} />
            </div>
            <div className="row">
              <span className="small muted">{t('certMembers')}</span>
              <Seg value={L.members} onChange={v => setL({ ...L, members: v })} options={[['each', t('certEach')], ['entry', t('certPerEntry')]]} />
            </div>
            <div className="row">
              <span className="small muted">{t('certDate')}</span>
              <input className="field narrow" type="date" value={L.date} onChange={e => setL({ ...L, date: e.target.value })} />
              {L.date && <button className="btn sm ghost" onClick={() => setL({ ...L, date: '' })}>{t('certDateClear')}</button>}
            </div>
            <p className="small muted">{t('certDateHelp')}</p>
            <div className="row">
              <span className="small muted">{t('certSuffix')}</span>
              <input className="field tiny" value={L.suffix} maxLength={10} onChange={e => setL({ ...L, suffix: e.target.value })} />
            </div>
            <label className="small muted">{t('certFTitle')}</label>
            <input className="field" value={L.title} maxLength={100} onChange={e => setL({ ...L, title: e.target.value })} />
            <label className="small muted">{t('certFBody')}</label>
            <textarea className="field" rows={2} value={L.body} maxLength={500} onChange={e => setL({ ...L, body: e.target.value })} />
            <p className="small muted">{t('certBodyHelp')}</p>
            <label className="small muted">{t('certFSigner')}</label>
            <input className="field" value={L.signer} maxLength={200} placeholder={t('certSignerPlaceholder')} onChange={e => setL({ ...L, signer: e.target.value })} />
          </div>
        </div>

        <details open={view === 'test'}>
          <summary><b>{t('certPlaces')}</b></summary>
          <table className="certtable">
            <thead><tr>
              <th>{t('certField')}</th><th>{t('certPrint')}</th><th>{t('certX')}</th><th>{t('certY')}</th><th>{t('certW')}</th><th>{t('certH')}</th>
              <th>{t('certSize')}</th><th>{t('certVertical')}</th><th>{t('certAlign')}</th>
            </tr></thead>
            <tbody>
              {CERT_FIELDS.map(k => {
                const f = L.fields[k];
                return (
                  <tr key={k} className={f.on ? '' : 'off'}>
                    <td>{labels[k]}</td>
                    <td><input type="checkbox" checked={f.on} onChange={e => setF(k, { on: e.target.checked })} /></td>
                    <td>{numIn(f.x, n => setF(k, { x: n }))}</td>
                    <td>{numIn(f.y, n => setF(k, { y: n }))}</td>
                    <td>{numIn(f.w, n => setF(k, { w: n }))}</td>
                    <td>{numIn(f.h, n => setF(k, { h: n }))}</td>
                    <td>{numIn(f.size, n => setF(k, { size: n }), 1)}</td>
                    <td><input type="checkbox" checked={f.vertical} onChange={e => setF(k, { vertical: e.target.checked })} /></td>
                    <td>
                      <select className="field tiny" value={f.align} onChange={e => setF(k, { align: e.target.value as CertField['align'] })}>
                        <option value="start">{t(f.vertical ? 'certTop' : 'certLeft')}</option>
                        <option value="center">{t('certCenter')}</option>
                        <option value="end">{t(f.vertical ? 'certBottom' : 'certRight')}</option>
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="small muted">{t('certPlacesHelp')}</p>
          <div className="row">
            <label className="btn sm">{t('certSampleImage')}<input type="file" accept="image/*" hidden onChange={e => {
              const file = e.target.files?.[0];
              if (bg) URL.revokeObjectURL(bg);
              setBg(file ? URL.createObjectURL(file) : null);
              if (file) setView('test');
              e.target.value = '';
            }} /></label>
            {bg && <button className="btn sm ghost" onClick={() => { URL.revokeObjectURL(bg); setBg(null); }}>{t('certSampleImageOff')}</button>}
            <span className="small muted">{t('certSampleImageHelp')}</span>
          </div>
        </details>
      </div>

      <div className="printroot certroot">
        {view === 'test'
          ? <CertPage L={L} vals={values(L, sample, tournament || t('certSampleTournament'))} test bg={bg} labels={labels} onDown={onDown} pageRef={page} />
          : items.length === 0 ? <p className="muted noprint">{t('certNone')}</p>
          : items.map(it => <CertPage key={it.key} L={L} vals={values(L, it, tournament)} />)}
      </div>
    </>
  );
}
