// Times from an earlier tournament: pick one, see how long its bouts and performances really took
// against its plan, and take those as this tournament's times (into the settings form, to be saved).
import { useEffect, useState } from 'react';
import { boutSeconds, poomsaeSetting, type CarriedTimes, type FileInfo, type Settings } from '@court-flow/shared';
import { api } from '../src/api.ts';
import type { T } from '../src/i18n.ts';

const mss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;

export function CarryTimes({ t, settings, onUse, onClose }: {
  t: T; settings: Settings; onUse: (patch: Partial<Settings>) => void; onClose: () => void;
}) {
  const [files, setFiles] = useState<FileInfo[] | null>(null);
  const [picked, setPicked] = useState('');
  const [times, setTimes] = useState<CarriedTimes | null>(null);
  const [useK, setUseK] = useState(true);
  const [useP, setUseP] = useState(true);
  const [err, setErr] = useState('');
  useEffect(() => {
    api.files().then(r => setFiles(r.files.filter(f => !f.practice)), () => setErr(t('saveFailed')));
  }, [t]);
  const pick = async (file: string) => {
    setPicked(file); setTimes(null); setErr('');
    try { setTimes((await api.timingOf(file)).times); } catch { setErr(t('saveFailed')); }
  };
  const wantK = settings.events !== 'P' && !!times?.K;
  const wantP = settings.events !== 'K' && !!times?.P;
  const newBout = times?.K ? { ...settings.bout, slackPct: times.K.slackPct } : settings.bout;
  const newPoomsae = times?.P ? poomsaeSetting(times.P.measuredSec) : settings.poomsaeSec;
  const use = () => {
    onUse({ ...(wantK && useK ? { bout: newBout } : {}), ...(wantP && useP ? { poomsaeSec: newPoomsae } : {}) });
    onClose();
  };

  return (
    <div className="modal-back" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-label={t('ctTitle')}>
        <h2>{t('ctTitle')}</h2>
        <p className="help">{t('ctHelp')}</p>
        {files === null ? <p className="muted">…</p> : (
          <ul className="grouplist">
            {files.map(f => (
              <li key={f.file} className={picked === f.file ? 'on' : ''}>
                <span><b>{f.name || '—'}</b> <span className="muted small">{f.current ? t('ctThis') : f.startedAt}</span></span>
                <span className="spacer" />
                <button className="btn sm" onClick={() => pick(f.file)}>{t('pick')}</button>
              </li>
            ))}
          </ul>
        )}
        {times && (
          <div className="subcard ctresult">
            {!times.K && !times.P && <p className="muted">{t('ctNone')}</p>}
            {times.K && (
              <div>
                <label className="check"><input type="checkbox" checked={useK && wantK} disabled={!wantK} onChange={e => setUseK(e.target.checked)} /> <b>{t('catK')}</b></label>
                <p>{t('ctBout', { plan: mss(times.K.plannedSec), real: mss(times.K.measuredSec), n: times.K.n })}</p>
                <p className="small">{t('ctSlack', { from: times.K.plannedSlack, to: times.K.slackPct })}</p>
                {times.K.capped && <p className="small warn-text">{t(times.K.capped === 'low' ? 'ctCappedLow' : 'ctCappedHigh')}</p>}
                {wantK && <p className="small">{t('ctBoutHere', { t: mss(boutSeconds(newBout)), was: mss(boutSeconds(settings.bout)) })}</p>}
              </div>
            )}
            {times.P && (
              <div>
                <label className="check"><input type="checkbox" checked={useP && wantP} disabled={!wantP} onChange={e => setUseP(e.target.checked)} /> <b>{t('catP')}</b></label>
                <p>{t('ctPoomsae', { plan: mss(times.P.plannedSec), real: mss(times.P.measuredSec), n: times.P.n })}</p>
                {wantP && <p className="small">{t('ctPoomsaeHere', { t: mss(newPoomsae), was: mss(settings.poomsaeSec) })}</p>}
              </div>
            )}
            <p className="small muted">{t('ctNote')}</p>
          </div>
        )}
        {err && <div className="msg err">{err}</div>}
        <div className="row end">
          <button className="btn" onClick={onClose}>{t('cancel')}</button>
          <button className="btn primary" disabled={!(wantK && useK) && !(wantP && useP)} onClick={use}>{t('ctUse')}</button>
        </div>
      </div>
    </div>
  );
}
