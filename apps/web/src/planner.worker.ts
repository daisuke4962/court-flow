// The automatic planner, off the screen's thread: simulated annealing for a set time, then the best plan.
// Once the day is published, the score also counts lateness against the published times and moves to
// another court, so the search keeps the published timetable as far as it can.
import { anneal, buildModel, complete, decode, quickPlan, score, toIds, toOrders, type State } from '@court-flow/shared';

export interface PlanRequest { state: State; dayId: string; budgetMs: number; seed: number; /** The time now, for a day under way. */ now?: number }
export interface PlanReply { courts: string[][]; end: number; evals: number; improved: boolean }

self.onmessage = (ev: MessageEvent<PlanRequest>) => {
  const { state, dayId, budgetMs, seed, now } = ev.data;
  const M = buildModel(state, dayId, now === undefined ? undefined : { now });
  // Start from the better of the quick plan (which includes the published one) and the plan there is
  // now, completed with any category it lacks.
  const quick = quickPlan(M);
  const existing = state.plans[dayId];
  let init = quick;
  let before = Infinity;
  if (existing) {
    const cur = toOrders(M, existing.courts);
    const whole = new Set(cur.flat()).size === M.divisions.length;
    const full = complete(M, cur);
    const f = score(M, decode(M, full));
    if (whole) before = f;
    if (f <= score(M, decode(M, quick))) init = full;
  }
  let x = seed >>> 0 || 1;
  const rand = () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
  const res = anneal(M, init, budgetMs, rand);
  const reply: PlanReply = { courts: toIds(M, res.orders), end: res.schedule.end_, evals: res.evals, improved: res.score < before - 1e-6 };
  (self as unknown as Worker).postMessage(reply);
};
