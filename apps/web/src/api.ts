// The host page's link to the server: the tournament as it stands, and one way to change it.
// Every change names the rev it was made from; if someone else changed the tournament first, the
// server refuses it as stale and sends the current state, which the page then shows.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Action, BackupDrive, BackupReply, CategoriesReply, ImportRecordReply, DeviceChange, DevicesReply, ErrorReply, FilesReply, LearnedReply, PublicReply, Push, Refusal, SheetsReply, StaffReply, StateReply, TimingReply, TunnelReply } from '@court-flow/shared';
import { setServerNow } from './clock.ts';

export class ApiError extends Error {
  constructor(readonly reply: ErrorReply, readonly status: number) { super(reply.error); }
  get refusal(): Refusal | undefined { return this.reply.refusal; }
}

/** What to tell the user when a change was refused or could not be saved. */
export function failText(e: unknown, t: (k: 'stale' | 'diskFailed' | 'hasResultsRefused' | 'saveFailed') => string): string {
  if (e instanceof ApiError) {
    if (e.reply.error === 'stale') return t('stale');
    if (e.reply.error === 'disk') return t('diskFailed');
    if (e.refusal?.detail?.some(d => d.startsWith('hasResults'))) return t('hasResultsRefused');
  }
  return t('saveFailed');
}

async function call<T>(path: string, body?: unknown, token?: string): Promise<T> {
  let res: globalThis.Response;
  try {
    const headers = new Headers();
    if (token) headers.set('Authorization', 'Bearer ' + token);
    if (body !== undefined) headers.set('Content-Type', 'application/json');
    res = await fetch(path, { headers, method: body === undefined ? 'GET' : 'POST', body: JSON.stringify(body) });
  } catch {
    throw new ApiError({ error: 'disk' }, 0);
  }
  const data = await res.json().catch(() => ({ error: 'badRequest' }));
  if (!res.ok) throw new ApiError(data as ErrorReply, res.status);
  return data as T;
}

export const api = {
  state: () => call<StateReply>('/api/state'),
  files: () => call<FilesReply>('/api/files'),
  newFile: (keepSettings: boolean) => call<StateReply>('/api/files/new', { keepSettings }),
  openFile: (file: string) => call<StateReply>('/api/files/open', { file }),
  timingOf: (file: string) => call<TimingReply>(`/api/files/timing?file=${encodeURIComponent(file)}`),
  categoriesOf: (file: string) => call<CategoriesReply>(`/api/files/categories?file=${encodeURIComponent(file)}`),
  learned: () => call<LearnedReply>('/api/import/learned'),
  learn: (learned: LearnedReply['learned']) => call<LearnedReply>('/api/import/learned', { learned }),
  devices: () => call<DevicesReply>('/api/devices'),
  changeDevice: (change: DeviceChange) => call<DevicesReply>('/api/devices/newKey', change),
  tunnel: () => call<TunnelReply>('/api/tunnel'),
  setTunnel: (on: boolean) => call<TunnelReply>('/api/tunnel', { on }),
  practice: (day: string, start: number) => call<StateReply>('/api/files/practice', { day, start }),
  trash: (file: string) => call<FilesReply>('/api/files/trash', { file }),
  backup: () => call<BackupReply>('/api/backup'),
  setBackup: (dir: string) => call<BackupReply>('/api/backup', { dir }),
  backupNow: () => call<BackupReply>('/api/backup/now', {}),
  drives: () => call<{ drives: BackupDrive[] }>('/api/backup/drives'),
  /** Takes in a record file (a backup copy); it is added to the list, not opened. */
  async importRecord(file: File): Promise<ImportRecordReply> {
    let res: globalThis.Response;
    try {
      res = await fetch(`/api/files/import?name=${encodeURIComponent(file.name)}`, {
        method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file,
      });
    } catch {
      throw new ApiError({ error: 'disk' }, 0);
    }
    const data = await res.json().catch(() => ({ error: 'notRecord' }));
    if (!res.ok) throw new ApiError(data as ErrorReply, res.status);
    return data as ImportRecordReply;
  },
  /** Sends a file's bytes; the server reads Excel or CSV into rows. */
  async readSheet(file: File): Promise<SheetsReply> {
    let res: globalThis.Response;
    try {
      res = await fetch(`/api/import/read?name=${encodeURIComponent(file.name)}`, {
        method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file,
      });
    } catch {
      throw new ApiError({ error: 'disk' }, 0);
    }
    const data = await res.json().catch(() => ({ error: 'sheet', sheet: 'damaged' }));
    if (!res.ok) throw new ApiError(data as ErrorReply, res.status);
    return data as SheetsReply;
  },
};

/** Ids for new athletes and entries: unique within the tournament, made on this page. */
const idPrefix = Math.random().toString(36).slice(2, 7);
let idCount = 0;
export const newId = () => `${idPrefix}${(idCount++).toString(36)}`;

export type Connection = 'connecting' | 'online' | 'offline';

/**
 * A reply kept current: fetched at start, fetched again whenever the server says it changed (another
 * window, a restart). Staff pair over HTTP before opening the socket.
 */
function useLive<R extends StateReply>(fetchState: () => Promise<R>, credential?: string, onFail?: (e: unknown) => void) {
  const [reply, setReply] = useState<R | null>(null);
  const [conn, setConn] = useState<Connection>('connecting');
  const latest = useRef<R | null>(null);
  const set = useCallback((r: R) => { latest.current = r; setReply(r); }, []);

  const refresh = useCallback(async () => {
    try { set(await fetchState()); setConn('online'); } catch (e) { setConn('offline'); onFail?.(e); }
  }, [set, fetchState, onFail]);

  useEffect(() => {
    if (credential === '') return;
    let ws: WebSocket | null = null;
    let timer: number | undefined;
    let stopped = false;
    const open = async () => {
      if (credential) {
        try {
          const initial = await call<R>('/api/staff/pair', {}, credential);
          if (stopped) return;
          set(initial);
        } catch (e) {
          if (stopped) return;
          setConn('offline');
          onFail?.(e);
          if (!(e instanceof ApiError && e.status === 403)) timer = window.setTimeout(open, 2000);
          return;
        }
      }
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${location.host}/ws`, credential ? ['staff', credential] : undefined);
      ws.onopen = () => { setConn('online'); refresh(); };
      ws.onmessage = ev => {
        try {
          const m = JSON.parse(ev.data) as Push;
          const cur = latest.current;
          if (m.t === 'changed' && (!cur || cur.rev !== m.rev || cur.file !== m.file)) refresh();
        } catch { /* ignore */ }
      };
      ws.onclose = ev => {
        if (stopped) return;
        if (ev.code === 4003) {
          onFail?.(new ApiError({ error: 'forbidden' }, 403));
          return;
        }
        setConn('offline');
        if (!stopped) timer = window.setTimeout(open, 2000);
      };
    };
    if (!credential) refresh();
    void open();
    return () => { stopped = true; window.clearTimeout(timer); ws?.close(); };
  }, [refresh, credential, set, onFail]);

  return { reply, conn, set, refresh, latest };
}

const hostState = () => api.state();

/** The tournament for the organiser's pages. `act` sends actions one after another. */
export function useTournament() {
  const { reply, conn, set, refresh, latest } = useLive(hostState);

  /** Sends the actions in order. Stops at the first refusal and throws it; the state shown is always the server's. */
  const act = useCallback(async (...actions: Action[]) => {
    for (const action of actions) {
      const base = latest.current?.rev ?? 0;
      try {
        set(await call<StateReply>('/api/act', { base, action }));
      } catch (e) {
        if (e instanceof ApiError && e.reply.reply) set(e.reply.reply);
        throw e;
      }
    }
  }, [set]);

  return { reply, conn, act, set, refresh };
}

/**
 * The tournament for a staff device, using the credential bound to this browser. `act` sends one change; a result or
 * score names the one it replaces (`prev`, see StaffActRequest). `denied` once the key is not accepted.
 */
export function useStaffTournament(k: string) {
  const [denied, setDenied] = useState(false);
  const fetchState = useCallback(async () => {
    const r = await call<StaffReply>('/api/staff/state', undefined, k);
    setServerNow(r.now);
    return r;
  }, [k]);
  const onFail = useCallback((e: unknown) => { if (e instanceof ApiError && e.status === 403) setDenied(true); }, []);
  const { reply, conn, set } = useLive(fetchState, k, onFail);
  const act = useCallback(async (action: Action, prev?: number | null) => {
    try {
      const r = await call<StaffReply>('/api/staff/act', { action, prev }, k);
      setServerNow(r.now);
      set(r);
    } catch (e) {
      if (e instanceof ApiError && e.reply.reply) set(e.reply.reply as StaffReply);
      if (e instanceof ApiError && e.reply.error === 'forbidden') setDenied(true);
      throw e;
    }
  }, [k, set]);
  return { reply, conn, act, denied };
}

/**
 * The tournament for view-only pages (monitors, phones), asked for every few seconds: the server answers
 * 204 while nothing has changed, and says how often to ask (less often from outside the venue).
 */
export function usePublicTournament() {
  const [reply, setReply] = useState<PublicReply | null>(null);
  const [conn, setConn] = useState<Connection>('connecting');
  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    let cur: PublicReply | null = null;
    const ask = async () => {
      let wait = cur?.poll ?? 5;
      try {
        const q = cur ? `?rev=${cur.rev}&file=${encodeURIComponent(cur.file)}` : '';
        const res = await fetch(`/api/public/state${q}`, { cache: 'no-store' });
        if (res.status === 200) {
          cur = await res.json() as PublicReply;
          setServerNow(cur.now);
          setReply(cur);
          wait = cur.poll;
        } else if (res.status !== 204) throw new Error(String(res.status));
        setConn('online');
      } catch {
        setConn('offline');
        wait = 5;
      }
      if (!stopped) timer = window.setTimeout(ask, wait * 1000);
    };
    void ask();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, []);
  return { reply, conn };
}
