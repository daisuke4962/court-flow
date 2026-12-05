// HQ's awards page: the awards desk's list, plus printing one category's certificates on the spot with
// the layout saved on the print page.
import { useEffect, useMemo, useState } from 'react';
import { ageBaseDate, type Action, type Category, type Entry, type StateReply } from '@court-flow/shared';
import { failText } from '../src/api.ts';
import { runningDay, today } from '../src/clock.ts';
import type { T } from '../src/i18n.ts';
import { printPage } from '../src/print.ts';
import { AwardsBoard } from '../src/Awards.tsx';
import { CertSheets } from './Certificates.tsx';
import type { SheetContext } from './Sheets.tsx';

export function AwardsPage({ t, reply, act }: { t: T; reply: StateReply; act: (...a: Action[]) => Promise<void> }) {
  const s = reply.state;
  const [dayId, setDayId] = useState(() => runningDay(s).id);
  const day = s.days.find(d => d.id === dayId) ?? s.days[0];
  const [note, setNote] = useState<string | null>(null);
  const [printing, setPrinting] = useState<Category | null>(null);
  const x: SheetContext = useMemo(() => {
    const members = new Map<string, Entry[]>();
    for (const e of s.entries) { const c = s.assigned[e.id]; if (c) members.set(c, [...(members.get(c) ?? []), e]); }
    return { t, s, athletes: new Map(s.athletes.map(a => [a.id, a])), members, on: ageBaseDate(s.settings, s.days, today()) };
  }, [t, s]);

  // Once the category's certificates are on the page (out of sight), print them, then take them away.
  useEffect(() => {
    if (!printing) return;
    let live = true;
    const id = setTimeout(() => {
      printPage(`${s.settings.name || t('untitled')}_${t('printCerts')}_${printing.name}`)
        .catch(() => setNote(t('saveFailed')))
        .finally(() => { if (live) setPrinting(null); });
    }, 100);
    return () => { live = false; clearTimeout(id); };
  }, [printing, s.settings.name, t]);

  const send = async (a: Action) => {
    try { await act(a); return true; } catch (e) { setNote(failText(e, t)); return false; }
  };

  return (
    <div className="awardspage">
      <div className="noprint">
        <p className="help">{t('awHqHelp')}</p>
        {s.days.length > 1 && (
          <div className="choice">
            {s.days.map((d, i) => <button key={d.id} className={d.id === day.id ? 'on' : ''} onClick={() => setDayId(d.id)}>{t('day', { n: i + 1 })}{d.date && ` ${d.date}`}</button>)}
          </div>
        )}
        {!s.certificate && <p className="small muted">{t('awNoLayout')}</p>}
        {note && <div className="msg err" onClick={() => setNote(null)}>{note}</div>}
        <AwardsBoard t={t} s={s} day={day} send={send} onPrint={c => (
          <button className="btn sm" disabled={!s.certificate || !!printing} title={s.certificate ? '' : t('awNoLayout')} onClick={() => setPrinting(c)}>{t('awPrint')}</button>
        )} />
      </div>
      {printing && <div className="awprint"><CertSheets x={x} cats={[printing]} /></div>}
    </div>
  );
}
