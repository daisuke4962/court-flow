// Devices and screens: the QR codes that open each court's page, the waiting area's and reception's on staff
// tablets or phones (with the key that lets them in), the code for everyone's phones, the venue
// monitors, and the link from outside the venue.
import { useEffect, useRef, useState } from 'react';
import type { Action, DeviceChange, DevicesReply, StateReply, TunnelReply } from '@court-flow/shared';
import type { T } from '../src/i18n.ts';
import { api } from '../src/api.ts';
import { printPage } from '../src/print.ts';
import { Seg } from './CategoryDialog.tsx';
import { RoleCards, type CardRole } from './RoleCards.tsx';
import { RosterEditor, RosterSheets } from './Roster.tsx';

const NOTE_KEY = 'court-flow-card-note';

export function DevicesPage({ t, reply, act, onDirty }: { t: T; reply: StateReply; act: (...a: Action[]) => Promise<void>; onDirty: (d: boolean) => void }) {
  const [d, setD] = useState<DevicesReply | null>(null);
  const [addr, setAddr] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [tunnel, setTunnel] = useState<TunnelReply | null>(null);
  // What the print button prints: the QR codes alone, or a page of steps for each role.
  const [sheet, setSheet] = useState<'qr' | 'cards' | 'roster'>(() => (location.hash === '#devices-cards' ? 'cards' : location.hash === '#devices-roster' ? 'roster' : 'qr'));
  const [note, setNote] = useState(() => localStorage.getItem(NOTE_KEY) ?? '');
  useEffect(() => { localStorage.setItem(NOTE_KEY, note); }, [note]);
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  useEffect(() => { api.tunnel().then(setTunnel, () => {}); }, []);
  useEffect(() => {
    if (busy) return;
    const refresh = async () => {
      const n = ++request.current;
      try {
        const devices = await api.devices();
        if (n === request.current && devices.file === reply.file) setD(devices);
      } catch { if (n === request.current) setFailed(true); }
    };
    void refresh();
    const timer = window.setInterval(refresh, 5000);
    return () => { request.current++; window.clearInterval(timer); };
  }, [busy, reply.file]);
  // While the link is starting, ask how it is going.
  useEffect(() => {
    if (tunnel?.state !== 'starting') return;
    const id = setTimeout(() => api.tunnel().then(setTunnel, () => {}), 1500);
    return () => clearTimeout(id);
  }, [tunnel]);
  const switchTunnel = async (on: boolean) => {
    if (on && !confirm(t(s.settings.publicNames ? 'tunNamesConfirm' : 'tunConfirm'))) return;
    try { setTunnel(await api.setTunnel(on)); } catch { setFailed(true); }
  };
  const s = reply.state;
  const courts = Math.max(1, ...s.days.map(x => x.courts));
  // Reception split over desks (on any day): a code for each desk instead of one for reception.
  const desks = Math.max(0, ...s.days.map(x => s.desks[x.id]?.count ?? 0));
  const recTitle = t(s.settings.weighIn && s.settings.events !== 'P' ? 'staffReceptionWeigh' : 'staffReception');
  const host = addr ?? d?.addresses[0]?.address ?? null;
  const cards = (d?.devices ?? []).map(({ role, invite, paired, device }) => {
    const url = host && d ? `http://${host}:${d.port}/staff/#${invite}` : '';
    const title = role.kind === 'court' ? t('schCourt', { n: role.court + 1 })
      : role.kind === 'waiting' ? t('staffWaiting') : role.kind === 'awards' ? t('staffAwards')
      : desks ? t('deskName', { n: role.desk }) : recTitle;
    const help = role.kind === 'court' ? t('devCourtHelp') : role.kind === 'waiting' ? t('devWaitingHelp')
      : role.kind === 'awards' ? t('devAwardsHelp') : desks ? t('devDeskHelp', { desk: title }) : t('devReceptionHelp');
    const card: CardRole = { ...role, url, device, desk: role.kind === 'reception' && desks ? role.desk : undefined };
    return { title, help, url, invite, paired, device, card };
  });
  const viewUrl = d && host ? `http://${host}:${d.port}/view/` : '';
  const monitors = [{ title: t('monAll'), q: '?screen=all' }, ...Array.from({ length: courts }, (_, c) => ({ title: t('monCourt', { n: c + 1 }), q: `?screen=court&court=${c + 1}` }))];
  const where = s.settings.resultEntry === 'hq' ? t('resultHq') : s.settings.resultEntry === 'court' ? t('resultCourt') : t('resultBoth');

  const change = async (action: DeviceChange) => {
    if (busy || (action.op !== 'add' && !confirm(t(action.op === 'reset' ? 'devNewKeyConfirm' : 'devReplaceConfirm')))) return;
    request.current++;
    setBusy(true);
    setFailed(false);
    try {
      const devices = await api.changeDevice(action);
      if (devices.file === reply.file) setD(devices);
    } catch { setFailed(true); }
    finally { setBusy(false); }
  };

  return (
    <div className="devices">
      <div className="noprint">
        <p className="help">{t('devHelp')}</p>
        <p className="help">{t('devResultEntry', { where })}</p>
        {failed && <div className="msg err">{t('saveFailed')}</div>}
        {d && !d.addresses.length && <div className="msg err">{t('devNoAddress')}</div>}
        {d && d.addresses.length > 1 && (
          <div className="row">
            <span className="small muted">{t('devAddress')}</span>
            <select className="field narrow" style={{ width: 'auto' }} value={host ?? ''} onChange={e => setAddr(e.target.value)}>
              {d.addresses.map(a => <option key={a.address} value={a.address}>{a.address}（{a.label}）</option>)}
            </select>
          </div>
        )}
        <div className="row">
          <Seg value={sheet} onChange={setSheet} options={[['qr', t('devSheetQr')], ['cards', t('devSheetCards')], ['roster', t('rosTitle')]]} />
          <button className="btn primary" disabled={sheet === 'roster' ? !s.roster.length : !host || !d || busy} onClick={() => printPage(`${s.settings.name || t('untitled')}_${t(sheet === 'cards' ? 'devSheetCards' : sheet === 'roster' ? 'rosTitle' : 'devSheetQr')}`)}>{t('doPrint')}</button>
          <button className="btn" disabled={!d || busy} onClick={() => change({ file: reply.file, op: 'reset' })}>{t('devNewKey')}</button>
        </div>
        <p className="help">{t('devFirewall')}</p>
        {sheet === 'roster' && <RosterEditor t={t} s={s} act={act} onDirty={onDirty} />}
        {sheet === 'cards' && (
          <div className="subcard">
            <p className="help">{t('cardsHelp')}</p>
            <label className="small muted">{t('cardNoteLabel')}</label>
            <textarea className="field" rows={2} value={note} maxLength={300} placeholder={t('cardNotePlaceholder')} onChange={e => setNote(e.target.value)} />
          </div>
        )}
      </div>
      {sheet === 'roster' && s.roster.length > 0 && <RosterSheets t={t} s={s} />}
      {sheet === 'cards' && d && host && (
        <RoleCards t={t} s={s} note={note} roles={[...cards.map(c => c.card), { kind: 'hq' }]} />
      )}
      {sheet === 'qr' && <>
      <h3 className="noprint">{t('devStaffTitle')}</h3>
      {d && host && (
        <div className="qrgrid">
          {cards.map(c => {
            const multiple = cards.some(x => x !== c && x.title === c.title);
            const update = (op: 'replace' | 'add' | 'remove') => change({ file: reply.file, op, invite: c.invite });
            return (
              <div key={c.invite} className="qrcard">
                <b className="qrtitle">{c.title} · #{c.device.slice(0, 6)}</b>
                <span className={`tag noprint${c.paired ? '' : ' idle'}`}>{t(c.paired ? 'devPaired' : 'devUnused')}</span>
                <img src={`/api/devices/qr?text=${encodeURIComponent(c.url)}`} alt={c.title} />
                <div className="small">{c.help}</div>
                <div className="small muted qrurl">{c.url}</div>
                <div className="row noprint">
                  <button className="btn sm" disabled={busy} onClick={() => update('replace')}>{t('devReplace')}</button>
                  <button className="btn sm" disabled={busy} onClick={() => update('add')}>{t('devAdd')}</button>
                  {multiple && <button className="btn sm ghost" disabled={busy} onClick={() => update('remove')}>{t('devRemove')}</button>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <h3 className="noprint">{t('devViewTitle')}</h3>
      <p className="help noprint">{t('devViewHelp')}</p>
      {d && host && (
        <div className="qrgrid">
          <div className="qrcard">
            <b className="qrtitle">{t('devPhones')}</b>
            <img src={`/api/devices/qr?text=${encodeURIComponent(viewUrl)}`} alt={t('devPhones')} />
            <div className="small">{t('devPhonesHelp')}</div>
            <div className="small muted qrurl">{viewUrl}</div>
          </div>
          {tunnel?.state === 'up' && tunnel.url && (
            <div className="qrcard">
              <b className="qrtitle">{t('tunCard')}</b>
              <img src={`/api/devices/qr?text=${encodeURIComponent(tunnel.url + '/view/')}`} alt={t('tunCard')} />
              <div className="small">{t(s.settings.publicNames ? 'tunCardNames' : 'tunCardHelp')}</div>
              <div className="small muted qrurl">{tunnel.url}/view/</div>
            </div>
          )}
        </div>
      )}

      </>}

      <section className="subcard noprint">
        <b>{t('devMonitors')}</b>
        <p className="help">{t('devMonitorsHelp')}</p>
        {monitors.map(m => (
          <div key={m.q} className="row">
            <span className="grow">{m.title} <span className="small muted">{d && host ? `http://${host}:${d.port}/view/${m.q}` : ''}</span></span>
            <button className="btn sm" onClick={() => window.open(`/view/${m.q}`, '_blank')}>{t('devOpen')}</button>
          </div>
        ))}
      </section>

      <section className="subcard noprint">
        <div className="row">
          <b>{t('tunTitle')}</b>
          <span className={`tag ${tunnel?.state === 'up' ? '' : 'idle'}`}>{t(tunnel?.state === 'up' ? 'tunUp' : tunnel?.state === 'starting' ? 'tunStarting' : tunnel?.state === 'error' && tunnel.error !== 'missing' ? 'tunError' : 'tunOff')}</span>
          <span className="spacer" />
          {tunnel?.state === 'up' || tunnel?.state === 'starting'
            ? <button className="btn" onClick={() => switchTunnel(false)}>{t('tunStop')}</button>
            : <button className="btn primary" onClick={() => switchTunnel(true)}>{t('tunStart')}</button>}
        </div>
        <p className="help">{t('tunHelp')}</p>
        <p className="help">{t(s.settings.publicNames ? 'tunNamesOn' : 'tunNamesOff')}</p>
        {tunnel?.error === 'missing' && <div className="msg err">{t('tunMissing')}</div>}
        {tunnel?.state === 'error' && tunnel.error !== 'missing' && <div className="msg err">{t('tunRetrying')}</div>}
      </section>
    </div>
  );
}
