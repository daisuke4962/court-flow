// Messages on the day, as the pages show them: the notices HQ posts (on every staff device, and on the
// screens when chosen), and on a staff device a button that calls HQ, with how HQ is answering.
import { useState } from 'react';
import {
  CALL_KINDS, CALL_TEXT_MAX, callFrom, clock,
  type Action, type CallKind, type HelpCall, type Notice,
} from '@court-flow/shared';
import type { Key, T } from './i18n.ts';
import { newId } from './api.ts';
import { nowSec } from './clock.ts';

export const KIND_KEY: Record<CallKind, Key> = { referee: 'msgKindReferee', equipment: 'msgKindEquipment', injury: 'msgKindInjury', other: 'msgKindOther' };

/** Who called, in words: "コート2", "待機所", "受付", "表彰". */
export function fromText(t: T, from: string): string {
  const f = callFrom(from);
  return typeof f === 'object' ? t('schCourt', { n: f.court }) : t(f === 'waiting' ? 'staffWaiting' : f === 'reception' ? 'staffReception' : 'staffAwards');
}

/** "3分前" from seconds. */
export const agoText = (t: T, at: number, now: number) => {
  const m = Math.max(0, Math.floor((now - at) / 60));
  return m < 1 ? t('msgJustNow') : t('msgMinAgo', { n: m });
};

export function NoticeBanner({ t, notices, className = 'noticebar' }: { t: T; notices: Notice[]; className?: string }) {
  if (!notices.length) return null;
  return (
    <div className={className} role="status">
      {notices.map(n => <div key={n.id}><b>📢 {t('msgNotice')}</b> {n.text} <span className="ntime">{clock(n.at)}</span></div>)}
    </div>
  );
}

/**
 * On a staff device: "call HQ" (what about, and a few words), and this device's calls that are not
 * over yet, with how HQ is answering and a way to close one that is sorted.
 */
export function StaffHelp({ t, from, calls, send }: {
  t: T; from: string; calls: HelpCall[];
  send: (a: Action) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<CallKind | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const mine = calls.filter(c => c.from === from && c.state !== 'done');
  const ready = kind !== null && (kind !== 'other' || text.trim().length > 0);
  const close = () => { setOpen(false); setKind(null); setText(''); };
  const go = async () => {
    if (!ready || busy) return;
    setBusy(true);
    const ok = await send({ t: 'call', call: { id: newId(), at: nowSec(), from, kind: kind!, text: text.trim() } });
    setBusy(false);
    if (ok) close();
  };

  return (
    <div className="staffhelp">
      <div className="row">
        {mine.map(c => (
          <div key={c.id} className={`mycall ${c.state}`}>
            <b>{t(KIND_KEY[c.kind])}</b>{c.text && ` ${c.text}`}
            <span className="small">{c.state === 'going' ? t('msgGoing', { t: clock(c.goingAt ?? c.at) }) : t('msgSent', { t: clock(c.at) })}</span>
            <button className="btn sm ghost" onClick={() => { if (confirm(t('msgCloseConfirm'))) void send({ t: 'callState', id: c.id, state: 'done', at: nowSec() }); }}>{t('msgSolved')}</button>
          </div>
        ))}
        <span className="spacer" />
        <button className="btn helpbtn" onClick={() => setOpen(true)}>📣 {t('msgCallHq')}</button>
      </div>
      {open && (
        <div className="modal-back" onClick={e => { if (e.target === e.currentTarget) close(); }}>
          <div className="modal" role="dialog" aria-label={t('msgCallHq')}>
            <h2>{t('msgCallHq')}</h2>
            <p className="help">{t('msgCallHelp')}</p>
            <div className="kindgrid">
              {CALL_KINDS.map(k => <button key={k} className={`btn big${kind === k ? ' primary' : ''}`} onClick={() => setKind(k)}>{t(KIND_KEY[k])}</button>)}
            </div>
            <input className="field" value={text} maxLength={CALL_TEXT_MAX} placeholder={t(kind === 'other' ? 'msgTextNeeded' : 'msgText')}
              onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void go(); }} aria-label={t('msgText')} />
            <div className="row end">
              <button className="btn" onClick={close}>{t('cancel')}</button>
              <button className="btn primary" disabled={!ready || busy} onClick={go}>{t('msgSend')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
