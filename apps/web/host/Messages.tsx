// HQ's side of the day's messages: calls from staff devices across the top of every page (with a chime
// when a new one comes in), answered with "on my way" and "done"; and the notices HQ posts, with the
// day's calls to look back on.
import { useEffect, useRef, useState } from 'react';
import { clock, MAX_NOTICES, NOTICE_TEXT_MAX, type Action, type HelpCall, type State } from '@court-flow/shared';
import { failText, newId } from '../src/api.ts';
import { nowSec } from '../src/clock.ts';
import type { T } from '../src/i18n.ts';
import { chime } from '../src/Announce.tsx';
import { agoText, fromText, KIND_KEY } from '../src/Messages.tsx';

export function CallsBar({ t, s, now, act, onRecord }: { t: T; s: State; now: number; act: (...a: Action[]) => Promise<void>; onRecord: (c: HelpCall) => void }) {
  const open = s.calls.filter(c => c.state !== 'done');
  const [err, setErr] = useState('');
  // A chime for a call that was not there before (not for those already open when the page loads).
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(open.map(c => c.id));
    if (seen.current && open.some(c => c.state === 'open' && !seen.current!.has(c.id))) void chime();
    seen.current = ids;
  }, [open.map(c => c.id).join(',')]);
  if (!open.length) return null;
  const answer = async (id: string, state: 'going' | 'done') => {
    try { await act({ t: 'callState', id, state, at: nowSec() }); setErr(''); } catch (e) { setErr(failText(e, t)); }
  };
  return (
    <div className="callsbar">
      {open.map(c => (
        <div key={c.id} className={`hqcall ${c.state}`}>
          <b>📣 {fromText(t, c.from)}</b>
          <span>{t(KIND_KEY[c.kind])}{c.text && `：${c.text}`}</span>
          <span className="small">{clock(c.at)}（{agoText(t, c.at, now)}）{c.state === 'going' && ` · ${t('msgGoingShort')}`}</span>
          <span className="spacer" />
          {c.kind === 'injury' && (s.incidents.some(x => x.callId === c.id)
            ? <span className="small">✓ {t('incRecorded')}</span>
            : <button className="btn sm" onClick={() => onRecord(c)}>{t('incRecord')}</button>)}
          {c.state === 'open' && <button className="btn sm" onClick={() => answer(c.id, 'going')}>{t('msgOnMyWay')}</button>}
          <button className="btn sm" onClick={() => answer(c.id, 'done')}>{t('msgDone')}</button>
        </div>
      ))}
      {err && <div className="small">{err}</div>}
    </div>
  );
}

export function MessagesDialog({ t, s, act, onClose }: { t: T; s: State; act: (...a: Action[]) => Promise<void>; onClose: () => void }) {
  const [text, setText] = useState('');
  const [screens, setScreens] = useState(true);
  const [err, setErr] = useState('');
  const run = async (a: Action) => {
    try { await act(a); setErr(''); return true; } catch (e) { setErr(failText(e, t)); return false; }
  };
  const post = async () => {
    if (!text.trim()) return;
    if (await run({ t: 'notice', notice: { id: newId(), at: nowSec(), text: text.trim(), screens } })) setText('');
  };
  const calls = [...s.calls].reverse();
  return (
    <div className="modal-back" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal wide" role="dialog" aria-label={t('msgTitle')}>
        <h2>{t('msgTitle')}</h2>
        <p className="help">{t('msgNoticeHelp')}</p>
        {s.notices.map(n => (
          <div key={n.id} className="row noticeitem">
            <span className="grow">📢 {n.text}</span>
            <span className="small muted">{clock(n.at)} · {t(n.screens ? 'msgToAll' : 'msgToStaff')}</span>
            <button className="btn sm ghost" onClick={() => void run({ t: 'noticeRemoved', id: n.id })}>{t('msgRemove')}</button>
          </div>
        ))}
        {s.notices.length < MAX_NOTICES && (
          <>
            <textarea className="field" rows={2} value={text} maxLength={NOTICE_TEXT_MAX} placeholder={t('msgNoticePlaceholder')} onChange={e => setText(e.target.value)} />
            <div className="row">
              <label className="check"><input type="checkbox" checked={screens} onChange={e => setScreens(e.target.checked)} /> {t('msgScreens')}</label>
              <span className="spacer" />
              <button className="btn primary" disabled={!text.trim()} onClick={post}>{t('msgPost')}</button>
            </div>
          </>
        )}
        {err && <div className="msg err">{err}</div>}
        <h3>{t('msgCallsTitle', { n: calls.length })}</h3>
        {!calls.length ? <p className="muted small">{t('msgNoCalls')}</p> : (
          <div className="tablewrap">
            <table className="table">
              <thead><tr><th>{t('msgColAt')}</th><th>{t('msgColFrom')}</th><th>{t('msgColWhat')}</th><th>{t('msgColState')}</th></tr></thead>
              <tbody>
                {calls.map(c => (
                  <tr key={c.id}>
                    <td className="num">{clock(c.at)}</td>
                    <td>{fromText(t, c.from)}</td>
                    <td>{t(KIND_KEY[c.kind])}{c.text && `：${c.text}`}</td>
                    <td className="small">{c.state === 'done' ? t('msgDoneAt', { t: clock(c.doneAt ?? c.at) }) : c.state === 'going' ? t('msgGoingShort') : t('msgWaiting')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="row end"><button className="btn" onClick={onClose}>{t('close')}</button></div>
      </div>
    </div>
  );
}
