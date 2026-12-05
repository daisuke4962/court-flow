// The organiser's checklist: what has to be ready before the day, on the morning, and once it is over
// (the venue, the protectors, the medals, the first-aid kit...). The app starts it from a list of its
// own; the organiser adds, changes and removes items, and ticks them off. A new tournament made from
// this one takes the list with every tick cleared.
import type { State } from './state.ts';

export type Phase = 'before' | 'day' | 'after';
export const PHASES: readonly Phase[] = ['before', 'day', 'after'];

export interface CheckItem {
  id: string;
  phase: Phase;
  text: string;
  done: boolean;
}

export const MAX_CHECK_ITEMS = 200;
export const CHECK_TEXT_MAX = 100;

const okId = (id: unknown) => typeof id === 'string' && id.length > 0 && id.length <= 40;

/** Why a whole list cannot be saved, or null. */
export function checkChecklist(items: CheckItem[]): string | null {
  if (!Array.isArray(items) || items.length > MAX_CHECK_ITEMS) return 'tooMany';
  const ids = new Set<string>();
  for (const x of items) {
    if (!x || !okId(x.id) || ids.has(x.id) || !PHASES.includes(x.phase) || typeof x.done !== 'boolean') return 'format';
    if (typeof x.text !== 'string' || !x.text.trim() || x.text.length > CHECK_TEXT_MAX) return 'text';
    ids.add(x.id);
  }
  return null;
}

export function checkChecked(s: State, id: string, done: boolean): string | null {
  if (typeof done !== 'boolean') return 'format';
  return s.checklist?.some(x => x.id === id) ? null : 'notFound';
}

/** The list as a new tournament takes it: every tick cleared. */
export const freshChecklist = (items: CheckItem[]) => items.map(x => ({ ...x, done: false }));
