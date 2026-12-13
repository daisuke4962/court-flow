// One printed page per role (each court, the waiting area, reception, awards, HQ): what to do, in order, with the QR code
// that opens the role's page, what to do when something goes wrong, and the venue's own notes. Made for
// volunteers who have not run a tournament before; the steps follow the screens' own words.
import { deskItems, onDuty, receptionRows, type State } from '@court-flow/shared';
import type { Key, T } from '../src/i18n.ts';
import { hoursText } from './Roster.tsx';

export interface CardRole { kind: 'court' | 'waiting' | 'reception' | 'awards' | 'hq'; court?: number; url?: string; device?: string; desk?: number }

const STEPS: Record<CardRole['kind'], Key[]> = {
  court: ['cardCourt1', 'cardCourt2', 'cardCourt3', 'cardCourt4'],
  waiting: ['cardWait1', 'cardWait2', 'cardWait3', 'cardWait4', 'cardWait5'],
  reception: ['cardRec1', 'cardRec2', 'cardRec3', 'cardRec4'],
  awards: ['cardAw1', 'cardAw2', 'cardAw3', 'cardAw4', 'cardAw5'],
  hq: ['cardHq1', 'cardHq2', 'cardHq3', 'cardHq4', 'cardHq5', 'cardHq6'],
};
const TROUBLE: Record<CardRole['kind'], Key[]> = {
  court: ['cardTroubleCallHq', 'cardTroubleOffline', 'cardTroubleKey', 'cardTroublePractice'],
  waiting: ['cardTroubleCallHq', 'cardTroubleOffline', 'cardTroubleKey', 'cardTroublePractice'],
  reception: ['cardTroubleCallHq', 'cardTroubleOffline', 'cardTroubleKey', 'cardTroublePractice'],
  awards: ['cardTroubleCallHq', 'cardTroubleOffline', 'cardTroubleKey', 'cardTroublePractice'],
  hq: ['cardTroubleCalls', 'cardTroubleRestart', 'cardTroubleBroken', 'cardTroublePracticeHq'],
};

function Card({ t, s, role, note }: { t: T; s: State; role: CardRole; note: string }) {
  const hqEntry = s.settings.resultEntry === 'hq';
  const weigh = s.settings.weighIn && s.settings.events !== 'P';
  const title = role.kind === 'court' ? t('cardCourtTitle', { n: (role.court ?? 0) + 1 }) : role.kind === 'waiting' ? t('cardWaitTitle')
    : role.kind === 'reception' ? `${t(weigh ? 'cardRecWeighTitle' : 'cardRecTitle')}${role.desk ? `（${t('deskName', { n: role.desk })}）` : ''}` : role.kind === 'awards' ? t('cardAwTitle') : t('cardHqTitle');
  // Where results are entered only at HQ, a court's page is for following the bouts. Reception weighs
  // only where the tournament does.
  const steps = role.kind === 'court' && hqEntry ? (['cardCourt1', 'cardCourt2', 'cardCourtHqOnly'] as Key[])
    : role.kind === 'reception' && weigh ? (['cardRec1', 'cardRec2', 'cardRec3', 'cardRecWeigh', 'cardRec4'] as Key[]) : STEPS[role.kind];
  // A desk's card says what it takes, day by day.
  const deskLines = role.desk ? s.days.flatMap((d, i) => {
    const plan = s.desks[d.id];
    if (!plan || role.desk! > plan.count) return [];
    const items = deskItems(s, d.id, plan.by, receptionRows(s, d.id)).filter(x => (plan.of[x.key] ?? 1) === role.desk);
    const list = items.map(x => x.label || t('recNoClub')).join('、') || t('deskEmpty');
    return [s.days.length > 1 ? `${t('day', { n: i + 1 })}：${list}` : list];
  }) : [];
  const people = onDuty(s.roster, role.kind, null, role.kind === 'court' ? (role.court ?? 0) + 1 : 0);
  return (
    <section className="sheet rolecard">
      <header className="cardhead">
        <div className="grow">
          <div className="tourn">{s.settings.name || t('untitled')}</div>
          <h1>{title}{role.device && <small> · #{role.device.slice(0, 6)}</small>}</h1>
          {role.url ? <p className="small">{t('cardScan')}</p> : <p className="small">{t('cardHqWhere')}</p>}
        </div>
        {role.url && <img className="cardqr" src={`/api/devices/qr?text=${encodeURIComponent(role.url)}`} alt="" />}
      </header>
      {people.length > 0 && (
        <p className="cardpeople"><b>{t('rosOnCard')}</b> {people.map(p => [p.name, [p.task, hoursText(p)].filter(Boolean).join(' ')].filter(Boolean).map((x, i) => (i ? `（${x}）` : x)).join('')).join('、')}</p>
      )}
      {deskLines.length > 0 && <p className="cardpeople"><b>{t('deskCardTakes')}</b> {deskLines.join(' / ')}</p>}
      <ol className="cardsteps">
        {steps.map(k => <li key={k}>{t(k)}</li>)}
        {role.kind === 'court' && !hqEntry && <li>{t('cardCourtScore')}</li>}
      </ol>
      <div className="cardbox">
        <b>{t('cardTrouble')}</b>
        <ul>{TROUBLE[role.kind].map(k => <li key={k}>{t(k)}</li>)}</ul>
      </div>
      <div className="cardbox cardnote">
        <b>{t('cardNote')}</b>
        {note && <p>{note}</p>}
        <div className="cardlines"><span /><span /><span /></div>
      </div>
    </section>
  );
}

export function RoleCards({ t, s, roles, note }: { t: T; s: State; roles: CardRole[]; note: string }) {
  return <div className="printroot">{roles.map((r, i) => <Card key={i} t={t} s={s} role={r} note={note} />)}</div>;
}
