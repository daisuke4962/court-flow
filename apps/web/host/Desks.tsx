// HQ's side of reception desks: how many desks, split by category or by club, shared out so each desk
// has about as many competitors, and moved by hand where that suits the hall better. Also the sign for
// each desk, printed to put up at it.
import { useMemo, useState } from 'react';
import {
  balanceDesks, deskItems, deskShares, desksOfRows, MAX_DESKS,
  type Action, type Day, type DeskBy, type DeskItem, type DeskPlan, type ReceptionRow, type State,
} from '@court-flow/shared';
import type { T } from '../src/i18n.ts';
import { Seg } from './CategoryDialog.tsx';

const byText = (t: T, by: DeskBy) => t(by === 'club' ? 'deskByClub' : 'deskByCategory');
const itemText = (t: T, by: DeskBy, x: DeskItem) => (by === 'club' ? x.label || t('recNoClub') : x.label);

export function DeskEditor({ t, s, day, rows, send, onPrint }: {
  t: T; s: State; day: Day; rows: ReceptionRow[];
  send: (a: Action) => Promise<boolean>;
  onPrint: () => void;
}) {
  const plan = s.desks[day.id] ?? null;
  const [open, setOpen] = useState(false);
  const by = plan?.by ?? 'category';
  const items = useMemo(() => deskItems(s, day.id, by, rows), [s, day.id, by, rows]);
  const desks = useMemo(() => (plan ? desksOfRows(s, day.id, rows) : null), [s, day.id, rows, plan]);
  const shares = plan && desks ? deskShares(plan, items, rows, desks) : [];

  const save = (p: DeskPlan | null) => send({ t: 'desks', dayId: day.id, plan: p });
  /** A fresh, even split; asks first when it replaces one already made. */
  const share = (count: number, b: DeskBy) => {
    if (count < 2) return save(null);
    if (plan && !confirm(t('deskRebalanceConfirm'))) return;
    return save({ by: b, count, of: balanceDesks(deskItems(s, day.id, b, rows), count) });
  };
  const move = (key: string, desk: number) => plan && save({ ...plan, of: { ...plan.of, [key]: desk } });

  return (
    <section className="subcard deskeditor">
      <div className="row">
        <b>{t('deskTitle')}</b>
        <span className="small muted grow">{plan ? t('deskSummary', { n: plan.count, by: byText(t, plan.by) }) : t('deskSummaryOne')}</span>
        {plan && <button className="btn sm" onClick={onPrint}>{t('deskPrint')}</button>}
        <button className="btn sm" onClick={() => setOpen(!open)}>{t(open ? 'deskClose' : 'deskEdit')}</button>
      </div>
      {open && (
        <>
          <p className="help">{t('deskHelp')}</p>
          <div className="row">
            <label className="row nowrap small">{t('deskCount')}
              <select className="field narrow" style={{ width: 'auto' }} value={plan?.count ?? 1} onChange={e => void share(Number(e.target.value), by)}>
                {Array.from({ length: MAX_DESKS }, (_, i) => <option key={i} value={i + 1}>{i ? i + 1 : t('deskOne')}</option>)}
              </select>
            </label>
            {plan && <Seg value={plan.by} onChange={b => void share(plan.count, b)} options={[['category', t('deskByCategory')], ['club', t('deskByClub')]]} />}
            {plan && <button className="btn sm" onClick={() => void share(plan.count, plan.by)}>{t('deskBalance')}</button>}
          </div>
          {plan && (
            <div className="deskgrid">
              {shares.map(d => (
                <div key={d.desk} className="deskcol">
                  <div className="row nowrap"><b className="grow">{t('deskName', { n: d.desk })}</b><span className="small muted">{t('deskShare', { here: d.here, total: d.total })}</span></div>
                  {!d.items.length && <p className="small muted">{t('deskEmpty')}</p>}
                  {d.items.map(x => (
                    <div key={x.key} className="row nowrap deskitem">
                      <span className="grow">{itemText(t, plan.by, x)} <span className="small muted">{t('deskPeople', { n: x.n })}</span></span>
                      <select className="field narrow" style={{ width: 'auto' }} value={d.desk} aria-label={t('deskMove')} onChange={e => void move(x.key, Number(e.target.value))}>
                        {Array.from({ length: plan.count }, (_, i) => <option key={i} value={i + 1}>{t('deskName', { n: i + 1 })}</option>)}
                      </select>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** One A4 sign per desk: its number, big, and what it takes. */
export function DeskSigns({ t, s, day, rows }: { t: T; s: State; day: Day; rows: ReceptionRow[] }) {
  const plan = s.desks[day.id];
  if (!plan) return null;
  const items = deskItems(s, day.id, plan.by, rows);
  const shares = deskShares(plan, items, rows, desksOfRows(s, day.id, rows));
  return (
    <div className="printroot">
      {shares.map(d => (
        <section key={d.desk} className="sheet desksign">
          <div className="tourn">{s.settings.name || t('untitled')}</div>
          <h1>{t('deskSignTitle', { n: d.desk })}</h1>
          <h2>{t(plan.by === 'club' ? 'deskSignClub' : 'deskSignCat')}</h2>
          <ul className={d.items.length > 14 ? 'cols' : ''}>{d.items.map(x => <li key={x.key}>{itemText(t, plan.by, x)}</li>)}</ul>
          {plan.by === 'category' && <p className="desknote">{t('deskSignNote')}</p>}
        </section>
      ))}
    </div>
  );
}
