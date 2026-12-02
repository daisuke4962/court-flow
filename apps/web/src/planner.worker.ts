// The automatic planner, off the screen's thread: simulated annealing for a set time, then the best plan.
import { anneal, buildModel, decode, quickPlan, score, toIds, toOrders, type State } from '@court-flow/shared';

export interface PlanRequest { state: State; dayId: string; budgetMs: number; seed: number }
export interface PlanReply { courts: string[][]; end: number; evals: number; improved: boolean }

self.onmessage = (ev: MessageEvent<PlanRequest>) => {
  const { state, dayId, budgetMs, seed } = ev.data;
  const M = buildModel(state, dayId);
  // Start from the better of the quick plan and the plan there is now (complete with any category it lacks).
  const quick = quickPlan(M);
  const existing = state.plans[dayId];
  let init = quick;
  let before = Infinity;
  if (existing) {
    const cur = toOrders(M, existing.courts);
    const placed = new Set(cur.flat());
    if (placed.size === M.divisions.length) {
      before = score(M, decode(M, cur));
      if (before <= score(M, decode(M, quick))) init = cur;
    }
  }
  let x = seed >>> 0 || 1;
  const rand = () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
  const res = anneal(M, init, budgetMs, rand);
  const reply: PlanReply = { courts: toIds(M, res.orders), end: res.schedule.end_, evals: res.evals, improved: res.score < before - 1e-6 };
  (self as unknown as Worker).postMessage(reply);
};
