"""A4: the whole day as one CP-SAT model, run offline as the reference (best known length and a proven
lower bound). Same rules as the Node methods in "division" mode:
  - each division whole on one eligible court; a court runs one bout at a time
  - bracket order with rest; round robin keeps rest between an athlete's bouts
  - two divisions that share an athlete never overlap, with `cross` between
  - at most `cap` divisions in progress on a court
  - poomsae first venue-wide / court by court, with the switch time
Time unit: 30 seconds (every duration in the generator is a multiple of 30 s).

  python solve.py <instances dir> <results.jsonl> <out cpsat.jsonl> <seconds> <workers> [ids...]
"""
import json, sys, time, os
from collections import defaultdict
from ortools.sat.python import cp_model

U = 30


def best_hints(results_path):
    best = {}
    with open(results_path, encoding='utf-8') as f:
        for line in f:
            r = json.loads(line)
            if r.get('mode') != 'division' or r.get('start') is None:
                continue
            if r['id'] not in best or r['makespan'] < best[r['id']]['makespan']:
                best[r['id']] = r
    return best


def solve(inst, hint, seconds, workers):
    p = inst['params']
    rest, cross, sw, cap = p['rest'] // U, p['cross'] // U, p['sw'] // U, p['cap']
    tasks, divs, courts = inst['tasks'], inst['divisions'], inst['courts']
    C = len(courts)
    dur = [t['dur'] // U for t in tasks]
    H = sum(dur) + sw + 10 * (rest + cross)               # a safe horizon
    if hint:
        H = min(H, hint['makespan'] // U + 1)               # nothing longer than the best known is needed
    m = cp_model.CpModel()
    elig = [[c for c in range(C) if d['kind'] in courts[c]] for d in divs]
    x = [{c: m.NewBoolVar(f'x{d}_{c}') for c in elig[d]} for d in range(len(divs))]
    for d in range(len(divs)):
        m.AddExactlyOne(x[d].values())
    s = [m.NewIntVar(0, H - dur[i], f's{i}') for i in range(len(tasks))]
    e = [s[i] + dur[i] for i in range(len(tasks))]
    per_court = defaultdict(list)
    for i, t in enumerate(tasks):
        for c in elig[t['div']]:
            per_court[c].append(m.NewOptionalFixedSizeIntervalVar(s[i], dur[i], x[t['div']][c], f'i{i}_{c}'))
    for c in range(C):
        m.AddNoOverlap(per_court[c])
    for i, t in enumerate(tasks):
        for j, lag in t['deps']:
            m.Add(s[i] >= e[j] + lag // U)
    # division spans
    div_tasks = defaultdict(list)
    for i, t in enumerate(tasks):
        div_tasks[t['div']].append(i)
    S = [m.NewIntVar(0, H, f'S{d}') for d in range(len(divs))]
    E = [m.NewIntVar(0, H, f'E{d}') for d in range(len(divs))]
    for d in range(len(divs)):
        m.AddMinEquality(S[d], [s[i] for i in div_tasks[d]])
        m.AddMaxEquality(E[d], [e[i] for i in div_tasks[d]])
    # round robin: rest between an athlete's bouts
    for d, dv in enumerate(divs):
        if not dv.get('rr'):
            continue
        by_ath = defaultdict(list)
        for i in div_tasks[d]:
            for a in tasks[i]['athletes']:
                by_ath[a].append(i)
        for a, ts in by_ath.items():
            m.AddNoOverlap([m.NewFixedSizeIntervalVar(s[i], dur[i] + rest, f'r{i}_{a}') for i in ts])
    # divisions sharing an athlete: no overlap, `cross` apart
    groups = set()
    by_ath = defaultdict(list)
    for d, dv in enumerate(divs):
        for a in dv['members']:
            by_ath[a].append(d)
    for ds in by_ath.values():
        if len(ds) > 1:
            groups.add(tuple(sorted(ds)))
    span = {}
    derived = []                 # (variable, function of the hinted spans) so a hint can be complete
    for g in groups:
        for d in g:
            if d not in span:
                L = m.NewIntVar(0, H + cross, f'L{d}')
                derived.append((L, lambda HS, HE, HC, d=d: HE[d] + cross - HS[d]))
                span[d] = m.NewIntervalVar(S[d], L, E[d] + cross, f'span{d}')
        m.AddNoOverlap([span[d] for d in g])
    # at most `cap` divisions in progress per court
    for c in range(C):
        ivs = []
        for d in range(len(divs)):
            if c in x[d]:
                L = m.NewIntVar(0, H, f'l{d}_{c}')
                derived.append((L, lambda HS, HE, HC, d=d: HE[d] - HS[d]))
                ivs.append(m.NewOptionalIntervalVar(S[d], L, E[d], x[d][c], f'sp{d}_{c}'))
        if ivs:
            m.AddCumulative(ivs, [1] * len(ivs), cap)
    # the day's layout
    P = [d for d, dv in enumerate(divs) if dv['kind'] == 'P']
    K = [d for d, dv in enumerate(divs) if dv['kind'] == 'K']
    if inst['order'] == 'poomsaeFirst' and P and K:
        pend = m.NewIntVar(0, H, 'pend')
        derived.append((pend, lambda HS, HE, HC: max(HE[d] for d in P)))
        m.AddMaxEquality(pend, [E[d] for d in P])
        for d in K:
            m.Add(S[d] >= pend + sw)
    if inst['order'] == 'courtByCourt' and P and K:
        for c in range(C):
            pc = m.NewIntVar(0, H, f'pend{c}')
            derived.append((pc, lambda HS, HE, HC, c=c: max([HE[d] for d in P if HC[d] == c] or [0])))
            for d in P:
                if c in x[d]:
                    m.Add(pc >= E[d]).OnlyEnforceIf(x[d][c])
            anyp = m.NewBoolVar(f'anyp{c}')
            derived.append((anyp, lambda HS, HE, HC, c=c: int(any(HC[d] == c for d in P))))
            m.AddBoolOr([x[d][c] for d in P if c in x[d]] or [m.NewConstant(0)]).OnlyEnforceIf(anyp)
            for d in P:
                if c in x[d]:
                    m.AddImplication(x[d][c], anyp)
            for d in K:
                if c in x[d]:
                    m.Add(S[d] >= pc + sw).OnlyEnforceIf([x[d][c], anyp])
    ms = m.NewIntVar(0, H, 'makespan')
    m.AddMaxEquality(ms, E)
    m.Minimize(ms)
    if hint and os.environ.get('FIXHINT'):
        # debugging: is the best Node schedule a solution of this model at all?
        for i in range(len(tasks)):
            m.Add(s[i] == hint['start'][i] // U)
        for d in range(len(divs)):
            m.Add(x[d][hint['courtOf'][d]] == 1)
    if hint:
        for i in range(len(tasks)):
            m.AddHint(s[i], hint['start'][i] // U)
        for d in range(len(divs)):
            for c, v in x[d].items():
                m.AddHint(v, 1 if hint['courtOf'][d] == c else 0)
        # every derived variable too, so the hint is a complete solution
        hs = [hint['start'][i] // U for i in range(len(tasks))]
        HS = [min(hs[i] for i in div_tasks[d]) for d in range(len(divs))]
        HE = [max(hs[i] + dur[i] for i in div_tasks[d]) for d in range(len(divs))]
        HC = hint['courtOf']
        for d in range(len(divs)):
            m.AddHint(S[d], HS[d]); m.AddHint(E[d], HE[d])
        for v, fn in derived:
            m.AddHint(v, fn(HS, HE, HC))
        m.AddHint(ms, max(HE))
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = seconds
    solver.parameters.num_workers = workers
    # repair_hint crashed OR-Tools 9.15 on some instances ("heuristics.fixed_search != nullptr"); off by default
    if os.environ.get('REPAIR_HINT'):
        solver.parameters.repair_hint = True
        solver.parameters.hint_conflict_limit = 10000
    t0 = time.time()
    st = solver.Solve(m)
    name = solver.StatusName(st)
    res = {'id': inst['id'], 'status': name, 'seconds': round(time.time() - t0, 1),
           'bound': int(solver.BestObjectiveBound()) * U}
    if st in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        res['makespan'] = int(solver.ObjectiveValue()) * U
        # the schedule itself, so the Node verifier can check it independently
        res['start'] = [solver.Value(v) * U for v in s]
        res['courtOf'] = [next(c for c, v in x[d].items() if solver.Value(v)) for d in range(len(divs))]
    else:
        res['makespan'] = -1
    return res


def main():
    inst_dir, results, out, seconds, workers = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4]), int(sys.argv[5])
    ids = sys.argv[6:] or sorted(f[:-5] for f in os.listdir(inst_dir) if f.endswith('.json'))
    hints = best_hints(results)
    for i in ids:
        with open(os.path.join(inst_dir, i + '.json'), encoding='utf-8') as f:
            inst = json.load(f)
        r = solve(inst, hints.get(i), seconds, workers)
        print(json.dumps(r), flush=True)
        with open(out, 'a', encoding='utf-8') as f:
            f.write(json.dumps(r) + '\n')


if __name__ == '__main__':
    main()
