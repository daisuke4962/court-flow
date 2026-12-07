// Devices and screens: the QR codes that open each court's page, the waiting area's and reception's on staff
// tablets or phones (with the key that lets them in), the code for everyone's phones, the venue
// monitors, and the link from outside the venue.
import { useEffect, useState } from 'react';
import type { Action, DevicesReply, StateReply, TunnelReply } from '@court-flow/shared';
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
  useEffect(() => { api.devices().then(setD, () => setFailed(true)); api.tunnel().then(setTunnel, () => {}); }, []);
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
  const url = (q: string) => (d && host ? `http://${host}:${d.port}/staff/?k=${d.key}${q}` : '');
  const cards: { title: string; q: string; help: string }[] = [
    ...Array.from({ length: courts }, (_, c) => ({ title: t('schCourt', { n: c + 1 }), q: `&court=${c + 1}`, help: t('devCourtHelp') })),
    { title: t('staffWaiting'), q: '&view=waiting', help: t('devWaitingHelp') },
    ...(desks ? Array.from({ length: desks }, (_, i) => ({ title: t('deskName', { n: i + 1 }), q: `&view=reception&desk=${i + 1}`, help: t('devDeskHelp', { desk: t('deskName', { n: i + 1 }) }) }))
      : [{ title: recTitle, q: '&view=reception', help: t('devReceptionHelp') }]),
    { title: t('staffAwards'), q: '&view=awards', help: t('devAwardsHelp') },
  ];
  const viewUrl = d && host ? `http://${host}:${d.port}/view/` : '';
  const monitors = [{ title: t('monAll'), q: '?screen=all' }, ...Array.from({ length: courts }, (_, c) => ({ title: t('monCourt', { n: c + 1 }), q: `?screen=court&court=${c + 1}` }))];
  const where = s.settings.resultEntry === 'hq' ? t('resultHq') : s.settings.resultEntry === 'court' ? t('resultCourt') : t('resultBoth');

  const renew = async () => {
    if (!confirm(t('devNewKeyConfirm'))) return;
    try { setD(await api.newKey()); } catch { setFailed(true); }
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
          <button className="btn primary" disabled={sheet === 'roster' ? !s.roster.length : !host} onClick={() => printPage(`${s.settings.name || t('untitled')}_${t(sheet === 'cards' ? 'devSheetCards' : sheet === 'roster' ? 'rosTitle' : 'devSheetQr')}`)}>{t('doPrint')}</button>
          <button className="btn" onClick={renew}>{t('devNewKey')}</button>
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
        <RoleCards t={t} s={s} note={note} roles={[
          ...Array.from({ length: courts }, (_, c): CardRole => ({ kind: 'court', court: c, url: url(`&court=${c + 1}`) })),
          { kind: 'waiting', url: url('&view=waiting') },
          ...(desks ? Array.from({ length: desks }, (_, i): CardRole => ({ kind: 'reception', desk: i + 1, url: url(`&view=reception&desk=${i + 1}`) }))
            : [{ kind: 'reception', url: url('&view=reception') } as CardRole]),
          { kind: 'awards', url: url('&view=awards') },
          { kind: 'hq' },
        ]} />
      )}
      {sheet === 'qr' && <>
      <h3 className="noprint">{t('devStaffTitle')}</h3>
      {d && host && (
        <div className="qrgrid">
          {cards.map(c => (
            <div key={c.q} className="qrcard">
              <b className="qrtitle">{c.title}</b>
              <img src={`/api/devices/qr?text=${encodeURIComponent(url(c.q))}`} alt={c.title} />
              <div className="small">{c.help}</div>
              <div className="small muted qrurl">{url(c.q)}</div>
            </div>
          ))}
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
