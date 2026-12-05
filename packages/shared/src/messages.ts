// Messages on the day. A staff device calls HQ (a referee short, a fault, an injury, something else)
// and sees HQ answer (on the way, then done). HQ posts notices to every staff device, and to the venue
// screens and phones when it chooses ("lunch 12:00-12:45", "court 3 runs 15 minutes late"). Both are
// kept in the record, so the day's calls can be looked back on.
import type { State } from './state.ts';

export type CallKind = 'referee' | 'equipment' | 'injury' | 'other';
export const CALL_KINDS: readonly CallKind[] = ['referee', 'equipment', 'injury', 'other'];
export type CallState = 'open' | 'going' | 'done';

export interface HelpCall {
  id: string;
  /** When it was sent, seconds from midnight (as in results). */
  at: number;
  /** Who called: a court ("c1" to "c8"), "waiting", "reception" or "awards". */
  from: string;
  kind: CallKind;
  /** A few words, if any. */
  text: string;
  state: CallState;
  /** When HQ answered it, and when it was closed. */
  goingAt?: number;
  doneAt?: number;
}

export interface Notice {
  id: string;
  at: number;
  text: string;
  /** Also on the venue screens and the page for phones (else staff devices only). */
  screens: boolean;
}

/** The record keeps the newest calls; older closed ones go first. */
export const MAX_CALLS = 300;
export const MAX_NOTICES = 10;
export const CALL_TEXT_MAX = 100;
export const NOTICE_TEXT_MAX = 200;

const FROM = /^(c[1-8]|waiting|reception|awards)$/;
const okAt = (at: unknown) => typeof at === 'number' && Number.isFinite(at) && at >= 0 && at < 7 * 86400;
const okId = (id: unknown) => typeof id === 'string' && id.length > 0 && id.length <= 40;

export function checkCall(s: State, c: Omit<HelpCall, 'state'>): string | null {
  if (!c || !okId(c.id) || !okAt(c.at)) return 'format';
  if (typeof c.from !== 'string' || !FROM.test(c.from)) return 'from';
  if (!CALL_KINDS.includes(c.kind)) return 'kind';
  if (typeof c.text !== 'string' || c.text.length > CALL_TEXT_MAX) return 'text';
  if (c.kind === 'other' && !c.text.trim()) return 'text';
  if (s.calls.some(x => x.id === c.id)) return 'id';
  return null;
}

export function checkCallState(s: State, id: string, state: CallState, at: number): string | null {
  if ((state !== 'going' && state !== 'done') || !okAt(at)) return 'format';
  const c = s.calls.find(x => x.id === id);
  if (!c) return 'notFound';
  if (c.state === 'done') return 'closed';
  if (state === 'going' && c.state === 'going') return 'same';
  return null;
}

export function checkNotice(s: State, n: Notice): string | null {
  if (!n || !okId(n.id) || !okAt(n.at) || typeof n.screens !== 'boolean') return 'format';
  if (typeof n.text !== 'string' || !n.text.trim() || n.text.length > NOTICE_TEXT_MAX) return 'text';
  if (!s.notices.some(x => x.id === n.id) && s.notices.length >= MAX_NOTICES) return 'tooMany';
  return null;
}

/** A new call added, keeping the record to MAX_CALLS (closed calls go first, oldest first). */
export function addCall(calls: HelpCall[], c: HelpCall): HelpCall[] {
  const out = [...calls, c];
  let over = out.length - MAX_CALLS;
  if (over <= 0) return out;
  return out.filter(x => !(over > 0 && x.state === 'done' && over-- > 0));
}

/** Who called, as a short key for the screens: a court number, or the role. */
export function callFrom(from: string): { court: number } | 'waiting' | 'reception' | 'awards' {
  return from.startsWith('c') ? { court: Number(from.slice(1)) } : (from as 'waiting' | 'reception' | 'awards');
}
