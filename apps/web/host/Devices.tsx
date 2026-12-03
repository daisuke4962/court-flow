// Staff devices: the QR codes that open each court's page and the waiting area's page on a tablet or
// phone on the venue's network, with the key that lets them in. Printed and put at each court.
import { useEffect, useState } from 'react';
import type { DevicesReply, StateReply } from '@court-flow/shared';
import type { T } from '../src/i18n.ts';
import { api } from '../src/api.ts';

export function DevicesPage({ t, reply }: { t: T; reply: StateReply }) {
  const [d, setD] = useState<DevicesReply | null>(null);
  const [addr, setAddr] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { api.devices().then(setD, () => setFailed(true)); }, []);
  const s = reply.state;
  const courts = Math.max(1, ...s.days.map(x => x.courts));
  const host = addr ?? d?.addresses[0]?.address ?? null;
  const url = (q: string) => (d && host ? `http://${host}:${d.port}/staff/?k=${d.key}${q}` : '');
  const cards: { title: string; q: string; help: string }[] = [
    ...Array.from({ length: courts }, (_, c) => ({ title: t('schCourt', { n: c + 1 }), q: `&court=${c + 1}`, help: t('devCourtHelp') })),
    { title: t('staffWaiting'), q: '&view=waiting', help: t('devWaitingHelp') },
  ];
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
          <button className="btn primary" disabled={!host} onClick={() => window.print()}>{t('doPrint')}</button>
          <button className="btn" onClick={renew}>{t('devNewKey')}</button>
        </div>
        <p className="help">{t('devFirewall')}</p>
      </div>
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
    </div>
  );
}
