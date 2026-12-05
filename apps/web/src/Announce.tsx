// Calling competitors to the waiting area: the words are made from the bout (court, bout number,
// category, each side's name read from its furigana, and club) and read aloud with the browser's own
// voice, after a chime. Nothing goes over the network: Windows has Japanese and English voices built in.
// The words stay on screen too, so they can be read out by a person where no voice is installed.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Athlete, Entry, WaitItem } from '@court-flow/shared';
import type { T } from './i18n.ts';
import { clubText, roundText } from './names.ts';
import type { WaitCtx } from './Waiting.tsx';

/** How a name is read: the furigana in Japanese (the kanji may be read wrongly), else the name. */
export function reading(e: Entry, athletes: Map<string, Athlete>, ja: boolean): string {
  const one = (id: string) => {
    const a = athletes.get(id);
    if (!a) return '';
    return ja && a.kana.trim() ? a.kana.trim() : a.name;
  };
  if (e.type === 'single') return one(e.athleteIds[0]);
  const sep = ja ? '、' : ', ';
  const members = e.athleteIds.map(one).filter(Boolean).join(sep);
  return e.label ? `${e.label}${sep}${members}` : members;
}

/**
 * The words for calling a bout's competitors: those not here yet, or everyone when all are here (or
 * none is known yet). Competitors on another court now are left out; they are busy.
 */
export function callText(ctx: WaitCtx, it: WaitItem): string {
  const { t, s, es, athletes } = ctx;
  const ja = document.documentElement.lang !== 'en';
  const cat = s.categories.find(c => c.id === it.catId);
  const known = it.sides.map((id, i) => ({ id, i, r: it.ready[i] })).filter(x => x.id && x.r !== 'elsewhere');
  const missing = known.filter(x => x.r === 'missing');
  const who = missing.length ? missing : known;
  const kyorugi = it.bout.label.kind !== 'score';
  const [sep, end] = ja ? ['、', '。'] : [', ', '.'];
  const parts = [
    t('callHead', { court: it.court + 1, no: it.bout.no }),
    `${cat?.name ?? ''}${sep}${roundText(it.bout.label, t)}${end}`,
    ...who.map(({ id, i }) => {
      const e = es.get(id!)!;
      const name = t('callName', { name: reading(e, athletes, ja) });
      const club = clubText(e, athletes);
      return `${kyorugi ? `${t(i === 0 ? 'colBlue' : 'colRed')}${sep}` : ''}${name}${club ? `${sep}${club}` : ''}${end}`;
    }),
    t('callTail'),
  ];
  return parts.join(' ');
}

// ---------- the voice ----------

interface VoiceSettings { voice: string; rate: number; twice: boolean; chime: boolean }
const STORE = 'court-flow-voice';
const DEFAULTS: VoiceSettings = { voice: '', rate: 0.9, twice: true, chime: true };
function loadSettings(): VoiceSettings {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE) ?? '{}') }; } catch { return DEFAULTS; }
}

const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

/** The voices for the page's language, ones on this PC first (they work without the internet). */
function useVoices(lang: string): SpeechSynthesisVoice[] {
  const [list, setList] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    if (!canSpeak) return;
    const load = () => setList(speechSynthesis.getVoices()
      .filter(v => v.lang.toLowerCase().startsWith(lang))
      .sort((a, b) => Number(b.localService) - Number(a.localService)));
    load();
    speechSynthesis.addEventListener('voiceschanged', load);
    return () => speechSynthesis.removeEventListener('voiceschanged', load);
  }, [lang]);
  return list;
}

/** "Pin-pon": two soft tones before a call, as in a hall (also when a staff device calls HQ). */
export function chime(): Promise<void> {
  return new Promise(resolve => {
    try {
      const ac = new AudioContext();
      const tone = (f: number, at: number) => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = 'sine';
        o.frequency.value = f;
        g.gain.setValueAtTime(0, ac.currentTime + at);
        g.gain.linearRampToValueAtTime(0.3, ac.currentTime + at + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + at + 0.7);
        o.connect(g).connect(ac.destination);
        o.start(ac.currentTime + at);
        o.stop(ac.currentTime + at + 0.75);
      };
      tone(659, 0);
      tone(523, 0.38);
      setTimeout(() => { void ac.close(); resolve(); }, 1200);
    } catch { resolve(); }
  });
}

function say(text: string, v: SpeechSynthesisVoice | undefined, rate: number, lang: string): Promise<void> {
  return new Promise(resolve => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = v?.lang ?? (lang === 'en' ? 'en-US' : 'ja-JP');
    if (v) u.voice = v;
    u.rate = rate;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    speechSynthesis.speak(u);
  });
}

/**
 * A caller for a page: `call(ctx, it)` reads a bout's call aloud, `speak(words)` any other words; `bar` shows the words being read, with
 * again and stop, and the voice settings. Calling again while one is being read replaces it.
 */
export function useCaller(t: T): { call: (ctx: WaitCtx, it: WaitItem) => void; speak: (words: string) => void; bar: ReactNode } {
  const lang = typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'ja';
  const voices = useVoices(lang);
  const [set, setSet] = useState<VoiceSettings>(loadSettings);
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = useRef(0);
  useEffect(() => { localStorage.setItem(STORE, JSON.stringify(set)); }, [set]);
  useEffect(() => () => { if (canSpeak) speechSynthesis.cancel(); }, []);

  const voice = voices.find(v => v.voiceURI === set.voice) ?? voices[0];
  const play = async (words: string) => {
    const me = ++run.current;
    setText(words);
    if (!canSpeak) return;
    speechSynthesis.cancel();
    setBusy(true);
    if (set.chime) await chime();
    for (let n = 0; n < (set.twice ? 2 : 1) && run.current === me; n++) await say(words, voice, set.rate, lang);
    if (run.current === me) setBusy(false);
  };
  const stop = () => { run.current++; if (canSpeak) speechSynthesis.cancel(); setBusy(false); };

  const bar = text === null ? null : (
    <div className="callbar">
      <div className="calltext">{busy && '🔊 '}{text}</div>
      <div className="row">
        <button className="btn sm" onClick={() => play(text)}>{t('callAgain')}</button>
        <button className="btn sm" onClick={busy ? stop : () => setText(null)}>{t(busy ? 'callStop' : 'close')}</button>
      </div>
      {!canSpeak || !voices.length ? <p className="small warn-text">{t('callNoVoice')}</p> : (
        <details className="small">
          <summary>{t('callSettings')}</summary>
          <div className="row">
            <select className="field narrow" style={{ width: 'auto' }} value={voice?.voiceURI ?? ''} onChange={e => setSet({ ...set, voice: e.target.value })}>
              {voices.map(v => <option key={v.voiceURI} value={v.voiceURI}>{v.name}</option>)}
            </select>
            <select className="field narrow" style={{ width: 'auto' }} value={set.rate} onChange={e => setSet({ ...set, rate: +e.target.value })}>
              <option value={0.75}>{t('callSlow')}</option>
              <option value={0.9}>{t('callNormal')}</option>
              <option value={1.05}>{t('callFast')}</option>
            </select>
            <label className="check"><input type="checkbox" checked={set.twice} onChange={e => setSet({ ...set, twice: e.target.checked })} /> {t('callTwice')}</label>
            <label className="check"><input type="checkbox" checked={set.chime} onChange={e => setSet({ ...set, chime: e.target.checked })} /> {t('callChime')}</label>
          </div>
        </details>
      )}
    </div>
  );
  return { call: (ctx, it) => { void play(callText(ctx, it)); }, speak: words => { void play(words); }, bar };
}
