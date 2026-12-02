// The draw: who meets whom. A bracket is a list of slots, a power of two long, paired (0,1), (2,3) and
// so on in the first round; an empty slot is a bye. A round robin or a poomsae ranked by score is just an
// order (who is listed, or performs, first).
//
// Drawing is random, so it happens on the page and the result travels inside the action; replaying the
// record never draws again.
//
// How a bracket is drawn:
//  - Every place in the bracket has a rank in the usual seeding order (1 and 2 at opposite ends, 3 and
//    4 in the other quarters, ...). Ranks above the number of entries are byes, so the byes fall to the
//    top ranks and are spread evenly.
//  - Seeds entered by hand take ranks 1, 2, 3, ... in that order.
//  - The others fill the places left, keeping athletes of the same club apart as far as the bracket
//    allows. It is best effort: many tries, the one where teammates meet latest wins, ties at random.
import type { Athlete, Entry } from './entries.ts';
import type { Category, Format } from './categories.ts';

export interface Draw {
  format: Format;
  /** Bracket: entry ids by place, null for a bye. Round robin and score: entry ids in order. */
  slots: (string | null)[];
  /** Confirmed (published): it is not drawn again, but it can still be changed by hand. */
  locked: boolean;
}

export const MAX_BRACKET = 256;

/** The smallest power of two that holds n entries (at least 2). */
export function bracketSize(n: number): number {
  let s = 2;
  while (s < n) s *= 2;
  return s;
}

/** The seeding rank of each place: for 8, [1, 8, 4, 5, 2, 7, 3, 6]. */
export function seedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap(r => [r, n + 1 - r]);
  }
  return order;
}

/** The round in which places i and j would meet (1 = first round). */
export const meetRound = (i: number, j: number) => Math.floor(Math.log2(i ^ j)) + 1;

export const roundsOf = (size: number) => Math.round(Math.log2(size));

/** Clubs an entry stands for: its athlete's, or every member's for a pair or team. */
export function clubsOf(e: Entry, athletes: Map<string, Athlete>): string[] {
  const out = new Set<string>();
  for (const id of e.athleteIds) {
    const c = athletes.get(id)?.club.normalize('NFKC').replace(/\s+/g, '');
    if (c) out.add(c);
  }
  return [...out];
}

const share = (a: string[], b: string[]) => a.some(x => b.includes(x));

/** How badly teammates meet early: each pair costs more the earlier they would meet. 0 is perfect. */
export function clubPenalty(slots: (string | null)[], clubs: Map<string, string[]>): number {
  const R = roundsOf(slots.length);
  let p = 0;
  for (let i = 0; i < slots.length; i++) {
    const a = slots[i];
    if (!a) continue;
    for (let j = i + 1; j < slots.length; j++) {
      const b = slots[j];
      if (b && share(clubs.get(a) ?? [], clubs.get(b) ?? [])) p += 4 ** (R - meetRound(i, j));
    }
  }
  return p;
}

/** First-round bouts between teammates, as pairs of places. */
export function clubClashes(slots: (string | null)[], clubs: Map<string, string[]>): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < slots.length; i += 2) {
    const a = slots[i], b = slots[i + 1];
    if (a && b && share(clubs.get(a) ?? [], clubs.get(b) ?? [])) out.push(i, i + 1);
  }
  return out;
}

function shuffle<T>(xs: T[], rand: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Draws a bracket. `seeds` are entry ids in seed order (only those among `ids` count); `clubs` gives
 * each entry's clubs. `tries` randomised placements are made and the one where teammates meet latest
 * is kept.
 */
export function drawBracket(ids: string[], seeds: string[], clubs: Map<string, string[]>, rand: () => number, tries = 200): (string | null)[] {
  const n = ids.length;
  const size = bracketSize(n);
  const R = roundsOf(size);
  const ranks = seedOrder(size);
  const placeOfRank = new Map(ranks.map((r, i) => [r, i]));
  const seeded = seeds.filter((id, i) => ids.includes(id) && seeds.indexOf(id) === i);
  const rest = ids.filter(id => !seeded.includes(id));

  const base: (string | null)[] = Array(size).fill(null);
  seeded.forEach((id, i) => { base[placeOfRank.get(i + 1)!] = id; });
  // The places the others may take: ranks after the seeds, up to the number of entries.
  const open: number[] = [];
  for (let r = seeded.length + 1; r <= n; r++) open.push(placeOfRank.get(r)!);

  // Bigger clubs go first, so they get spread before the bracket fills up.
  const clubSize = new Map<string, number>();
  for (const id of ids) for (const c of clubs.get(id) ?? []) clubSize.set(c, (clubSize.get(c) ?? 0) + 1);
  const weight = (id: string) => Math.max(0, ...(clubs.get(id) ?? []).map(c => clubSize.get(c) ?? 0));

  let best: (string | null)[] = base;
  let bestP = Infinity;
  for (let t = 0; t < Math.max(1, tries) && bestP > 0; t++) {
    const slots = [...base];
    const free = new Set(open);
    // Places taken so far, by club.
    const byClub = new Map<string, number[]>();
    const take = (id: string, p: number) => { for (const c of clubs.get(id) ?? []) byClub.set(c, [...(byClub.get(c) ?? []), p]); };
    base.forEach((id, p) => { if (id) take(id, p); });
    const order = shuffle(rest, rand).sort((a, b) => weight(b) - weight(a));
    for (const id of order) {
      const mates = (clubs.get(id) ?? []).flatMap(c => byClub.get(c) ?? []);
      let low = Infinity;
      let pick: number[] = [];
      for (const p of free) {
        let cost = 0;
        for (const q of mates) cost += 4 ** (R - meetRound(p, q));
        if (cost < low) { low = cost; pick = [p]; } else if (cost === low) pick.push(p);
      }
      const p = pick[Math.floor(rand() * pick.length)];
      slots[p] = id;
      free.delete(p);
      take(id, p);
    }
    const pen = clubPenalty(slots, clubs);
    if (pen < bestP) { bestP = pen; best = slots; }
  }
  return best;
}

/** An order for a round robin or a poomsae ranked by score: seeds first, then the rest at random. */
export function drawOrder(ids: string[], seeds: string[], rand: () => number): string[] {
  const seeded = seeds.filter((id, i) => ids.includes(id) && seeds.indexOf(id) === i);
  return [...seeded, ...shuffle(ids.filter(id => !seeded.includes(id)), rand)];
}

/** Makes the draw of a category from its entries (withdrawn ones are left out). */
export function makeDraw(c: Category, entries: Entry[], seeds: string[], athletes: Map<string, Athlete>, rand: () => number): Draw {
  const ids = entries.filter(e => !e.withdrawn).map(e => e.id);
  if (c.format !== 'bracket') return { format: c.format, slots: drawOrder(ids, seeds, rand), locked: false };
  const clubs = new Map(entries.map(e => [e.id, clubsOf(e, athletes)]));
  return { format: 'bracket', slots: drawBracket(ids, seeds, clubs, rand), locked: false };
}

/** Round-robin bouts by round (circle method): pairs of positions in the order. */
export function roundRobinRounds(n: number): [number, number][][] {
  if (n < 2) return [];
  const ps = Array.from({ length: n % 2 ? n + 1 : n }, (_, i) => i);
  const m = ps.length;
  const rounds: [number, number][][] = [];
  for (let r = 0; r < m - 1; r++) {
    const round: [number, number][] = [];
    for (let i = 0; i < m / 2; i++) {
      const a = ps[i], b = ps[m - 1 - i];
      if (a < n && b < n) round.push(a < b ? [a, b] : [b, a]);
    }
    rounds.push(round);
    ps.splice(1, 0, ps.pop()!);
  }
  return rounds;
}

/** Why a draw does not fit its category, for `check`. */
export function checkDraw(d: Draw, c: Category, members: Set<string>): string[] {
  if (!d || typeof d !== 'object' || !Array.isArray(d.slots) || typeof d.locked !== 'boolean') return ['format'];
  if (d.format !== c.format) return ['format'];
  const out: string[] = [];
  if (d.format === 'bracket') {
    const n = d.slots.length;
    if (n < 2 || n > MAX_BRACKET || (n & (n - 1)) !== 0) out.push('size');
  } else if (d.slots.some(x => x === null) || d.slots.length > MAX_BRACKET) out.push('size');
  const ids = d.slots.filter((x): x is string => x !== null);
  if (ids.some(x => typeof x !== 'string' || !members.has(x))) out.push('member');
  if (new Set(ids).size !== ids.length) out.push('twice');
  return out;
}

/** Members of a category not placed in its draw. */
export function unplaced(d: Draw, memberIds: string[]): string[] {
  const placed = new Set(d.slots);
  return memberIds.filter(id => !placed.has(id));
}
