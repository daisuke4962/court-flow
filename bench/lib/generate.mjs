// Benchmark instances: a seeded generator in the PSPLIB manner. The same (class, index) always gives the
// same tournament. Times are whole seconds.
//
// Classes (research plan): S ~200 bouts on 3-4 courts, M ~350 on 5-6, L ~500 on 8.
// Formats cycle through the six the user named: kyorugi only, poomsae only, both at once on shared courts,
// poomsae then kyorugi venue-wide, poomsae then kyorugi court by court, and courts kept per event.
import { rng, mix } from './rng.mjs';

export const CLASSES = {
  S: { athletes: [220, 280], courts: [3, 4] },
  M: { athletes: [380, 460], courts: [5, 6] },
  L: { athletes: [560, 660], courts: [8] },
};
export const FORMATS = ['K', 'P', 'KP-parallel', 'KP-poomsaeFirst', 'KP-courtByCourt', 'KP-split'];

const AGES = [
  { key: 'kids', ja: '小学生', share: 0.35, mean: { M: [32, 7], F: [31, 7] } },
  { key: 'cadet', ja: 'カデット', share: 0.25, mean: { M: [48, 10], F: [45, 8] } },
  { key: 'junior', ja: 'ジュニア', share: 0.2, mean: { M: [62, 11], F: [54, 8] } },
  { key: 'senior', ja: 'シニア', share: 0.2, mean: { M: [70, 11], F: [58, 8] } },
];
// WT tables for cadet, junior and senior. Kids have no official classes; the organiser makes their own.
const WEIGHTS = {
  kids: { M: [24, 27, 30, 33, 36, 40, 44, 49], F: [24, 27, 30, 33, 36, 40, 44, 49] },
  cadet: { M: [33, 37, 41, 45, 49, 53, 57, 61, 65], F: [29, 33, 37, 41, 44, 47, 51, 55, 59] },
  junior: { M: [45, 48, 51, 55, 59, 63, 68, 73, 78], F: [42, 44, 46, 49, 52, 55, 59, 63, 68] },
  senior: { M: [54, 58, 63, 68, 74, 80, 87], F: [46, 49, 53, 57, 62, 67, 73] },
};
// Rounds x round length per age, as domestic entry forms state them.
const TIME_SETS = {
  short: { kids: [2, 60], cadet: [2, 90], junior: [3, 90], senior: [3, 120] },
  long: { kids: [3, 60], cadet: [3, 90], junior: [3, 120], senior: [3, 120] },
};
const ROUND_BREAK = 30, CHANGEOVER = 90, STOPPAGE = 1.3;   // a planned bout = fighting time x 1.3 for stoppages
const boutSeconds = ([rounds, len]) => Math.round((rounds * len * STOPPAGE + (rounds - 1) * ROUND_BREAK + CHANGEOVER) / 30) * 30;
const POOMSAE_PER = 180;                                  // two poomsae and the scoring, per athlete or pair

export function generate(cls, idx) {
  const spec = CLASSES[cls];
  const r = rng(mix('instance', cls, idx));
  const format = FORMATS[idx % FORMATS.length];
  const m = r.pick(spec.courts);
  const N = r.range(...spec.athletes);
  const params = {
    rest: r.pick([6, 10, 15]) * 60,
    cross: 15 * 60,
    sw: 10 * 60,
    cap: 3,
    per: POOMSAE_PER,
    timeSet: r.pick(['short', 'long']),
    dual: format.startsWith('KP') ? r.pick([0, 0.1, 0.3]) : 0,
    rrSmall: r.next() < 0.5,
    clubs: r.range(15, 40),
  };
  const order = format === 'KP-poomsaeFirst' ? 'poomsaeFirst' : format === 'KP-courtByCourt' ? 'courtByCourt' : 'parallel';
  const pCourts = Math.max(1, Math.round(m / 5));
  const courts = format === 'KP-split'
    ? [...Array(m - pCourts).fill('K'), ...Array(pCourts).fill('P')]
    : Array(m).fill(format === 'K' ? 'K' : format === 'P' ? 'P' : 'KP');

  // ---- athletes ----
  const clubW = Array.from({ length: params.clubs }, (_, i) => 1 / (i + 1));
  const clubSum = clubW.reduce((a, b) => a + b);
  const pickClub = () => { let x = r.next() * clubSum; for (let i = 0; i < clubW.length; i++) { x -= clubW[i]; if (x <= 0) return i; } return 0; };
  const athletes = [];
  for (let i = 0; i < N; i++) {
    const x = r.next();
    let acc = 0, ai = 0;
    for (; ai < AGES.length - 1; ai++) { acc += AGES[ai].share; if (x < acc) break; }
    const age = AGES[ai];
    const gender = r.next() < 0.6 ? 'M' : 'F';
    const [mu, sd] = age.mean[gender];
    const weight = Math.max(18, r.normal(mu, sd));
    let k, p;
    if (format === 'K') { k = true; p = false; }
    else if (format === 'P') { k = false; p = true; }
    else { k = r.next() >= 0.2; p = !k || r.next() < params.dual; }
    const dan = r.next() < (ai === 0 ? 0.2 : 0.5);
    athletes.push({ id: i, club: pickClub(), age: ai, gender, weight, k, p, dan });
  }

  // ---- divisions ----
  const divisions = [];
  const kMap = new Map();
  for (const a of athletes.filter(a => a.k)) {
    const t = WEIGHTS[AGES[a.age].key][a.gender];
    let wi = t.findIndex(w => a.weight <= w); if (wi < 0) wi = t.length;
    const key = `${a.age}|${a.gender}|${wi}`;
    if (!kMap.has(key)) kMap.set(key, { age: a.age, gender: a.gender, wi, members: [] });
    kMap.get(key).members.push(a);
  }
  // A class with one entrant merges into its neighbour (the organiser would be asked; here we say yes).
  for (const d of [...kMap.values()].sort((a, b) => a.wi - b.wi)) {
    if (d.members.length !== 1) continue;
    const near = [d.wi + 1, d.wi - 1].map(w => `${d.age}|${d.gender}|${w}`).find(k => kMap.has(k) && kMap.get(k) !== d);
    if (!near) continue;
    kMap.get(near).members.push(...d.members);
    kMap.delete(`${d.age}|${d.gender}|${d.wi}`);
  }
  const kDivs = [...kMap.values()].filter(d => d.members.length >= 2)
    .sort((a, b) => a.age - b.age || a.gender.localeCompare(b.gender) || a.wi - b.wi);
  const pMap = new Map();
  for (const a of athletes.filter(a => a.p)) {
    const key = `${a.age}|${a.gender}|${a.dan ? 1 : 0}`;
    if (!pMap.has(key)) pMap.set(key, { age: a.age, gender: a.gender, dan: a.dan, members: [] });
    pMap.get(key).members.push(a);
  }
  const pDivs = [...pMap.values()].sort((a, b) => a.age - b.age || a.gender.localeCompare(b.gender) || Number(a.dan) - Number(b.dan));

  const tasks = [];
  const G = { M: '男子', F: '女子' };
  for (const d of pDivs) {
    const id = divisions.length;
    const members = r.shuffle(d.members.map(a => a.id));      // the drawn performing order
    divisions.push({ id, kind: 'P', name: `プムセ ${AGES[d.age].ja}${G[d.gender]}${d.dan ? '有段' : '級'}`, age: d.age, members, rr: false });
    tasks.push({ id: tasks.length, div: id, kind: 'P', round: 1, dur: members.length * POOMSAE_PER, deps: [], athletes: members, per: POOMSAE_PER });
  }
  for (const d of kDivs) {
    const id = divisions.length;
    const dur = boutSeconds(TIME_SETS[params.timeSet][AGES[d.age].key]);
    const n = d.members.length;
    const rr = params.rrSmall && n >= 3 && n <= 5;
    const t = WEIGHTS[AGES[d.age].key][d.gender];
    const wl = d.wi < t.length ? `-${t[d.wi]}kg` : `+${t[t.length - 1]}kg`;
    divisions.push({ id, kind: 'K', name: `${AGES[d.age].ja}${G[d.gender]}${wl}`, age: d.age, members: d.members.map(a => a.id), rr, dur });
    if (rr) roundRobin(tasks, id, d.members.map(a => a.id), dur, r);
    else bracket(tasks, id, d.members, dur, params.rest, r);
  }
  return {
    id: `${cls}${String(idx).padStart(2, '0')}`, cls, idx, format, order, courts, params,
    athletes: N, divisions, tasks,
  };
}

// Single elimination: byes go where the top seeds would sit, then teammates are spread as far apart as the
// bracket allows (biggest club first, each into the free slot that meets its teammates latest).
function seedOrder(size) { let o = [1]; while (o.length < size) { const n = o.length * 2; o = o.flatMap(s => [s, n + 1 - s]); } return o; }
function bracket(tasks, div, members, dur, rest, r) {
  const n = members.length;
  let size = 1; while (size < n) size *= 2;
  const byClub = new Map();
  for (const a of r.shuffle([...members])) { if (!byClub.has(a.club)) byClub.set(a.club, []); byClub.get(a.club).push(a.id); }
  const clubs = r.shuffle([...byClub.values()]).sort((a, b) => b.length - a.length);
  const order = seedOrder(size);
  const open = order.map((s, i) => (s <= n ? i : -1)).filter(i => i >= 0);
  const slots = Array(size).fill(null);
  const meet = (i, j) => Math.floor(Math.log2(i ^ j)) + 1;
  for (const club of clubs) {
    const placed = [];
    for (const a of club) {
      const free = r.shuffle(open.filter(i => slots[i] === null));
      const score = i => (placed.length ? Math.min(...placed.map(j => meet(i, j))) : 0);
      let best = free[0];
      for (const i of free) if (score(i) > score(best)) best = i;
      slots[best] = a; placed.push(best);
    }
  }
  let nodes = slots.map(a => (a === null ? null : { task: null, set: [a] }));
  const rounds = Math.log2(size);
  for (let round = 1; nodes.length > 1; round++) {
    const next = [];
    for (let i = 0; i < nodes.length; i += 2) {
      const [x, y] = [nodes[i], nodes[i + 1]];
      if (!x || !y) { next.push(x || y); continue; }
      const t = { id: tasks.length, div, kind: 'K', round, rounds, dur, deps: [x, y].filter(z => z.task !== null).map(z => [z.task, rest]), athletes: [...x.set, ...y.set] };
      tasks.push(t);
      next.push({ task: t.id, set: t.athletes });
    }
    nodes = next;
  }
}

// Round robin by the circle method: everyone meets everyone, a round at a time.
function roundRobin(tasks, div, ids, dur, r) {
  const list = r.shuffle([...ids]);
  if (list.length % 2) list.push(null);
  const n = list.length;
  for (let round = 1; round < n; round++) {
    for (let i = 0; i < n / 2; i++) {
      const a = list[i], b = list[n - 1 - i];
      if (a !== null && b !== null) tasks.push({ id: tasks.length, div, kind: 'K', round, rounds: n - 1, dur, deps: [], athletes: [a, b] });
    }
    list.splice(1, 0, list.pop());
  }
}
