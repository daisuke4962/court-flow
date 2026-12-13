// The organiser's PC runs this server. It holds the tournament, writes every change to the record on
// disk before confirming it (store.ts), and serves the pages.
//
// Stability comes before speed: one change at a time, checked before it is written, written before it
// is applied; a page whose view is out of date is told so instead of overwriting someone else's change.
import express, { type Request, type Response } from 'express';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { StaffAccess, deviceId, permitted } from './staff.ts';
import QRCode from 'qrcode';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  apply, carriedTimes, check, FIELDS, freshChecklist, initialState, publicState, refereeFeed, replay, STAFF_ACTIONS, staffState,
  type Action, type ActRequest, type DeviceChange, type DevicesReply, type StaffRole, type PublicReply, type StaffActRequest, type StaffReply, type TunnelReply, type CategoriesReply, type ErrorCode, type ErrorReply, type Field, type FilesReply, type LearnedReply, type Push,
  type SheetsReply, type State, type StateReply, type TimingReply, type ImportRecordReply, type RefFeedReply,
} from '@court-flow/shared';
import { Store, lastName, readOther } from './store.ts';
import { Backup, drives } from './backup.ts';
import { readSheets, SheetReadError } from './sheet.ts';
import { detectPrimaryIPv4, isLoopback, lanCandidates } from './net.ts';
import { Tunnel, viaTunnel } from './tunnel.ts';

const PORT = Number(process.env.CF_PORT || process.env.PORT || 8790);
// Bundled into the desktop app there is no import.meta; everything it needs comes from the environment.
const HERE = import.meta.url ? dirname(fileURLToPath(import.meta.url)) : process.cwd();
const ROOT = join(HERE, '..', '..', '..');
const WEB_DIST = process.env.CF_WEB_DIST || join(ROOT, 'apps', 'web', 'dist');
const DATA_DIR = process.env.CF_DATA_DIR || join(ROOT, 'data');
const APP_VERSION = process.env.CF_APP_VERSION || readVersion() || 'dev';
// Cloudflare's program for the link from outside the venue; the desktop app ships it beside the pages.
const CLOUDFLARED = process.env.CF_CLOUDFLARED || join(ROOT, 'apps', 'desktop', 'vendor', 'cloudflared.exe');
function readVersion(): string | null {
  try { return JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version ?? null; } catch { return null; }
}

// A long day must not end on one unexpected error: log it and carry on. Every change is already on
// disk, so the worst case is one refused request.
process.on('uncaughtException', e => console.error('uncaught:', e));
process.on('unhandledRejection', e => console.error('unhandled rejection:', e));

const store = new Store(DATA_DIR);
const backup = new Backup(join(DATA_DIR, 'backup.json'), () => store.file, store.dir);
// A practice copy is not the tournament: it is not backed up.
backup.skip = () => !!store.practice;
let state: State = initialState();
let rev = 0;
let skipped = 0;
/** Seconds added to the real clock while a practice copy is open, so its clock runs from the time chosen. */
let practiceOffset = 0;

const realSeconds = () => { const d = new Date(); return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds(); };
/** The time of day results are stamped with and the day is planned from: the practice clock in a practice copy. */
const secondsNow = () => (realSeconds() + practiceOffset + 86400) % 86400;

function load() {
  const r = store.read();
  const out = replay(r.actions);
  state = out.state;
  rev = r.actions.length;
  skipped = out.skipped + r.damaged;
  // Each time a practice copy is opened, its clock starts again from the time it was made with.
  practiceOffset = store.practice ? store.practice.start - realSeconds() : 0;
  if (r.newer) console.warn(`record: ${store.name} was written by a newer version of the app`);
  if (skipped) console.warn(`record: ${skipped} line(s) of ${store.name} could not be applied`);
  console.log(`record: ${store.name}, ${rev} action(s)`);
}
load();
// A copy on start too: the folder may have been away (the stick out) when the app was last closed.
backup.changed();

const reply = (): StateReply => ({
  app: APP_VERSION, file: store.name, rev, skipped, state,
  practice: store.practice ? { ...store.practice, offset: practiceOffset } : null,
});

// ---------- pages that are open ----------

const sockets = new Set<WebSocket>();
const staffSockets = new Map<WebSocket, string>();
let current: { file: string; access: StaffAccess } | undefined;
function access() {
  if (current?.file !== store.name) current = { file: store.name, access: new StaffAccess(DATA_DIR, store.name) };
  current.access.sync(state);
  return current.access;
}
function disconnectRevoked() {
  let active: StaffAccess | undefined;
  if (current?.file !== store.name) current = undefined;
  else {
    try { active = access(); }
    catch (e) { console.error('staff credentials unavailable', e); }
  }
  for (const [ws, id] of staffSockets) if (!active?.has(id)) {
    sockets.delete(ws);
    staffSockets.delete(ws);
    ws.close(4003, 'Access changed');
  }
}
function broadcast() {
  disconnectRevoked();
  const msg = JSON.stringify({ t: 'changed', rev, file: store.name } satisfies Push);
  for (const ws of sockets) if (ws.readyState === WebSocket.OPEN) ws.send(msg);
}

// ---------- http ----------

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '10mb' }));

// ---------- staff devices ----------

// The organiser's pages answer only on this PC. From the venue's network: the staff page and its API,
// and the view-only pages. From outside the venue (the link arrives from cloudflared on this PC, so it
// looks local; Cloudflare's headers tell it apart): the view-only pages alone.
const STAFF_PATHS = /^\/(staff(\/|$)|api\/staff\/)/;
const PUBLIC_PATHS = /^\/(view(\/|$)|assets\/|api\/public\/|favicon)/;
app.use((req, res, next) => {
  if (/^\/api\/(staff|devices)(\/|$)/.test(req.path)) res.setHeader('Cache-Control', 'no-store');
  const outside = viaTunnel(req.headers);
  const local = !outside && isLoopback(req.socket.remoteAddress);
  if (!local && req.path === '/') return res.redirect('/view/');
  if (local || PUBLIC_PATHS.test(req.path) || (!outside && STAFF_PATHS.test(req.path))) return next();
  res.status(404).end();
});

const fail = (res: Response, status: number, error: ErrorCode, extra: Omit<ErrorReply, 'error'> = {}) =>
  res.status(status).json({ error, ...extra } satisfies ErrorReply);

app.get('/api/health', (_req, res) => { res.json({ ok: true, app: APP_VERSION }); });
app.get('/api/state', (_req, res) => { res.json(reply()); });

/** Checks, writes and applies one action; false (with the refusal sent) if it did not go in. */
function commit(res: Response, action: Action): boolean {
  const refusal = check(state, action);
  if (refusal) { fail(res, 400, refusal.code, { refusal }); return false; }
  try {
    store.append(rev + 1, action);
  } catch (e) {
    console.error('record: write failed', e);
    fail(res, 500, 'disk');
    return false;
  }
  state = apply(state, action);
  rev++;
  backup.changed();
  return true;
}

app.post('/api/act', (req: Request, res: Response) => {
  const body = req.body as Partial<ActRequest>;
  if (!body || typeof body.base !== 'number' || !body.action || typeof body.action !== 'object') return fail(res, 400, 'badRequest');
  if (body.base !== rev) return fail(res, 409, 'stale', { reply: reply() });
  if (!commit(res, body.action)) return;
  res.json(reply());
  broadcast();
});

interface Session { role: StaffRole; device: string }
function session(req: Request, res: Response, pair = false): Session | undefined {
  try {
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
    const slot = access().authenticate(token, pair);
    if (slot) return { role: slot.role, device: deviceId(slot) };
    fail(res, 403, 'forbidden');
  } catch (e) {
    console.error('staff access:', e);
    fail(res, 500, 'disk');
  }
}
function staffReply(who: Session): StaffReply {
  const filtered = staffState(state);
  filtered.calls = filtered.calls.filter(c => c.id.startsWith(who.device + '.'));
  return { ...reply(), ...who, state: filtered, now: secondsNow() };
}
app.post('/api/staff/pair', (req, res) => {
  const who = session(req, res, true);
  if (who) res.json(staffReply(who));
});
app.get('/api/staff/state', (req, res) => {
  const who = session(req, res);
  if (who) res.json(staffReply(who));
});

/** When the result or score an action replaces was recorded (null: none). */
function prevAt(a: Action): number | null {
  if (a.t === 'result' || a.t === 'resultRemoved') return state.results[a.categoryId]?.[a.bout]?.at ?? null;
  if (a.t === 'score') return state.scores[a.categoryId]?.[a.entryId]?.at ?? null;
  return null;
}

app.post('/api/staff/act', (req, res) => {
  const who = session(req, res);
  if (!who) return;
  const body = req.body as Partial<StaffActRequest>;
  const a = body?.action;
  if (!a || !(STAFF_ACTIONS as readonly string[]).includes(a.t)) return fail(res, 400, 'badRequest');
  const result = a.t === 'result' || a.t === 'resultRemoved' || a.t === 'score';
  if ((result && state.settings.resultEntry === 'hq') || (a.t === 'callState' && a.state !== 'done')
    || (a.t === 'checkin' && a.allow !== undefined)) return fail(res, 403, 'hqOnly', { reply: staffReply(who) });
  if (!permitted(state, who.role, who.device, a)) return fail(res, 403, 'wrongRole', { reply: staffReply(who) });
  if (result && body.prev !== undefined && body.prev !== prevAt(a)) return fail(res, 409, 'stale', { reply: staffReply(who) });
  // Only a non-secret device label is recorded. HQ can answer any call, staff can close their own.
  if (a.t === 'call') {
    if (typeof a.call.id !== 'string' || !a.call.id) return fail(res, 400, 'badRequest');
    a.call.id = who.device + '.' + a.call.id;
  }
  if (!commit(res, a)) return;
  res.json(staffReply(who));
  broadcast();
});

// ---------- view-only pages ----------

// Every phone asks every few seconds, so the trimmed tournament is made once per change and kept as text.
const publicCache = new Map<boolean, { rev: number; file: string; json: string }>();
function publicJson(names: boolean): string {
  const hit = publicCache.get(names);
  if (hit && hit.rev === rev && hit.file === store.name) return hit.json;
  const json = JSON.stringify(publicState(state, names));
  publicCache.set(names, { rev, file: store.name, json });
  return json;
}
app.get('/api/public/state', (req, res) => {
  const outside = viaTunnel(req.headers);
  res.setHeader('Cache-Control', 'no-store');
  if (Number(req.query.rev) === rev && req.query.file === store.name) return res.status(204).end();
  const names = !outside || state.settings.publicNames;
  // From outside the venue every request goes through the tunnel, which takes only so many at once.
  const head: Omit<PublicReply, 'state'> = { app: APP_VERSION, file: store.name, rev, now: secondsNow(), names, poll: outside ? 15 : 5, practice: !!store.practice };
  res.type('json').send(`${JSON.stringify(head).slice(0, -1)},"state":${publicJson(names)}}`);
});

// ---------- Referee Flow ----------

// The referee assignment app, on the chair's PC on the venue's network, asks every few seconds for each
// court's bouts to come. Not through the outside link: it carries names and who may meet whom. Worked out
// once per change and per quarter minute (the expected times move with the clock).
let feedCache: { key: string; json: string } | null = null;
app.get('/api/public/referees', (req, res) => {
  if (viaTunnel(req.headers)) return res.status(404).end();
  res.setHeader('Cache-Control', 'no-store');
  const n = Math.min(50, Math.max(1, Math.round(Number(req.query.n)) || 12));
  const now = secondsNow();
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const key = `${store.name}|${rev}|${n}|${today}|${Math.floor(now / 15)}`;
  if (feedCache?.key !== key) {
    const body: RefFeedReply = { app: APP_VERSION, file: store.name, rev, now, practice: !!store.practice, ...refereeFeed(state, today, now, n) };
    feedCache = { key, json: JSON.stringify(body) };
  }
  res.type('json').send(feedCache.json);
});

// ---------- the link from outside the venue ----------

const tunnel = new Tunnel(CLOUDFLARED, PORT, s => console.log(`tunnel: ${s.state}${s.url ? ' ' + s.url : ''}${s.error ? ' (' + s.error + ')' : ''}`));
app.get('/api/tunnel', (_req, res) => { res.json(tunnel.status satisfies TunnelReply); });
app.post('/api/tunnel', (req, res) => {
  if (req.body?.on) { if (tunnel.status.state === 'error') tunnel.stop(); tunnel.start(); } else tunnel.stop();
  res.json(tunnel.status satisfies TunnelReply);
});
// The tunnel is a separate program: it must never outlive this one.
// The tunnel is a separate program: it must never outlive this one. The desktop shell calls this on
// quit, and the exit handler covers a server run from the terminal.
const shutdown = () => tunnel.stop();
(globalThis as { __cfShutdown?: () => void }).__cfShutdown = shutdown;
process.on('exit', shutdown);
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { shutdown(); process.exit(0); });

async function devices(res: Response, change?: DeviceChange) {
  try {
    if (change) {
      if (change.file !== store.name || !access().change(change)) return fail(res, 409, 'stale');
      disconnectRevoked();
    }
    const addresses = lanCandidates(await detectPrimaryIPv4());
    const address = server.address();
    const port = address && typeof address === 'object' ? address.port : PORT;
    res.json({ file: store.name, devices: access().devices(), port, addresses } satisfies DevicesReply);
  } catch (e) {
    console.error('staff devices:', e);
    fail(res, 500, 'disk');
  }
}
app.get('/api/devices', (_req, res) => devices(res));
app.post('/api/devices/newKey', (req, res) => devices(res, req.body ?? {}));
app.get('/api/devices/qr', async (req, res) => {
  const text = String(req.query.text ?? '');
  if (!text || text.length > 500) return fail(res, 400, 'badRequest');
  try {
    res.type('image/svg+xml').send(await QRCode.toString(text, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' }));
  } catch {
    fail(res, 400, 'badRequest');
  }
});

app.get('/api/files', (_req, res) => {
  res.json({ files: store.list(lastName) } satisfies FilesReply);
});

/** A new tournament. With keepSettings, the shape and times carry over; the name and dates do not. */
app.post('/api/files/new', (req, res) => {
  const keep = !!req.body?.keepSettings;
  const prev = state;
  try {
    store.startNew();
    state = initialState();
    rev = 0;
    skipped = 0;
    if (keep) {
      const carried: Action[] = [
        { t: 'settings', settings: { ...prev.settings, name: '', venue: '' } },
        { t: 'days', days: prev.days.map(d => ({ ...d, date: '' })) },
        // The categories carry over too (the organiser's own, reused year to year); the entries do not.
        ...(prev.categories.length ? [{ t: 'categoriesAdded' as const, categories: prev.categories }] : []),
        // So does the certificate layout (the same paper, year after year), except a fixed date.
        ...(prev.certificate ? [{ t: 'certificate' as const, layout: { ...prev.certificate, date: '' } }] : []),
        // The helpers too (often the same people, year to year), to be changed as needed.
        ...(prev.roster.length ? [{ t: 'roster' as const, duties: prev.roster }] : []),
        // And the checklist, with every tick cleared.
        ...(prev.checklist ? [{ t: 'checklist' as const, items: freshChecklist(prev.checklist) }] : []),
      ];
      for (const a of carried) {
        if (check(state, a)) continue;
        store.append(rev + 1, a);
        state = apply(state, a);
        rev++;
      }
    }
  } catch (e) {
    console.error('record: could not start a new one', e);
    return fail(res, 500, 'disk');
  }
  backup.changed();
  res.json(reply());
  broadcast();
});

/** The categories of another record, to reuse them. The record is replayed, not opened. */
app.get('/api/files/categories', (req, res) => {
  const name = String(req.query.file ?? '');
  const actions = readOther(DATA_DIR, name);
  if (!actions) return fail(res, 404, 'notFound');
  const { state: st } = replay(actions);
  res.json({ categories: st.categories, days: st.days } satisfies CategoriesReply);
});

/** How long bouts really took at a tournament (this one, or an earlier one), for the next one's times. */
app.get('/api/files/timing', (req, res) => {
  const name = String(req.query.file ?? '');
  if (name === store.name) return res.json({ times: carriedTimes(state) } satisfies TimingReply);
  const actions = readOther(DATA_DIR, name);
  if (!actions) return fail(res, 404, 'notFound');
  res.json({ times: carriedTimes(replay(actions).state) } satisfies TimingReply);
});

app.post('/api/files/open', (req, res) => {
  const name = String(req.body?.file ?? '');
  if (!store.open(name)) return fail(res, 404, 'notFound');
  load();
  backup.changed();
  res.json(reply());
  broadcast();
});

/**
 * A practice copy of the open record, opened: staff practise on it with the same devices, and nothing
 * in the real record changes. `start` is when its clock starts (seconds); the day being practised is
 * dated today, so it runs as the tournament day would.
 */
app.post('/api/files/practice', (req, res) => {
  const start = Number(req.body?.start);
  const dayId = String(req.body?.day ?? '');
  if (!Number.isInteger(start) || start < 0 || start >= 86400) return fail(res, 400, 'badRequest');
  try {
    store.startPractice(start);
    load();
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const day = state.days.find(x => x.id === dayId) ?? state.days[0];
    if (day && day.date !== today) {
      // Only one day can be today: another day with today's date is moved off it.
      const a: Action = { t: 'days', days: state.days.map(x => (x.id === day.id ? { ...x, date: today } : x.date === today ? { ...x, date: '' } : x)) };
      if (!check(state, a)) { store.append(rev + 1, a); state = apply(state, a); rev++; }
    }
  } catch (e) {
    console.error('record: could not make a practice copy', e);
    return fail(res, 500, 'disk');
  }
  res.json(reply());
  broadcast();
});

app.post('/api/files/trash', (req, res) => {
  if (!store.trash(String(req.body?.file ?? ''))) return fail(res, 400, 'notPractice');
  res.json({ files: store.list(lastName) } satisfies FilesReply);
});

/** A record from elsewhere (a backup copy), added to the list; it is not opened. */
app.post('/api/files/import', express.raw({ type: () => true, limit: '200mb' }), (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) return fail(res, 400, 'notRecord');
  try {
    const r = store.importRecord(String(req.query.name ?? ''), req.body);
    if (!r) return fail(res, 400, 'notRecord');
    res.json(r satisfies ImportRecordReply);
  } catch (e) {
    console.error('record: could not take one in', e);
    fail(res, 500, 'disk');
  }
});

// ---------- backup ----------

app.get('/api/backup', (_req, res) => { res.json(backup.status()); });
app.get('/api/backup/drives', (_req, res) => { res.json({ drives: drives(DATA_DIR) }); });
app.post('/api/backup', async (req, res) => {
  const r = await backup.setDir(String(req.body?.dir ?? ''));
  if (r === 'bad') return fail(res, 400, 'backupBad');
  if (r === 'own') return fail(res, 400, 'backupOwn');
  if (r === 'unwritable') return fail(res, 400, 'backupUnwritable');
  res.json(r);
});
app.post('/api/backup/now', async (_req, res) => { await backup.run(); res.json(backup.status()); });

// ---------- entry sheets ----------

const MAX_SHEET_BYTES = 30 * 1024 * 1024;
app.post('/api/import/read', express.raw({ type: () => true, limit: MAX_SHEET_BYTES }), (req, res) => {
  const name = String(req.query.name ?? '');
  if (!Buffer.isBuffer(req.body) || !req.body.length) return fail(res, 400, 'sheet', { sheet: 'empty' });
  try {
    res.json(readSheets(req.body, name) satisfies SheetsReply);
  } catch (e) {
    if (e instanceof SheetReadError) return fail(res, 400, 'sheet', { sheet: e.code });
    console.error('import: could not read', name, e);
    return fail(res, 400, 'sheet', { sheet: 'damaged' });
  }
});

// Which heading meant which field, kept beside the records so the next tournament's sheet maps itself.
const LEARNED = join(DATA_DIR, 'import-mapping.json');
function readLearned(): Record<string, Field> {
  try {
    const o = JSON.parse(readFileSync(LEARNED, 'utf8'));
    return Object.fromEntries(Object.entries(o).filter(([, f]) => (FIELDS as readonly string[]).includes(f as string))) as Record<string, Field>;
  } catch { return {}; }
}
app.get('/api/import/learned', (_req, res) => { res.json({ learned: readLearned() } satisfies LearnedReply); });
app.post('/api/import/learned', (req, res) => {
  const add = (req.body as Partial<LearnedReply>)?.learned;
  if (!add || typeof add !== 'object') return fail(res, 400, 'badRequest');
  const learned = { ...readLearned() };
  for (const [k, f] of Object.entries(add)) if (typeof k === 'string' && k.length <= 60 && (FIELDS as readonly string[]).includes(f)) learned[k] = f;
  try {
    // Written beside, then renamed over: a crash never leaves half a file.
    writeFileSync(LEARNED + '.tmp', JSON.stringify(learned, null, 1));
    renameSync(LEARNED + '.tmp', LEARNED);
  } catch (e) {
    console.error('import: could not save the mapping', e);
    return fail(res, 500, 'disk');
  }
  res.json({ learned } satisfies LearnedReply);
});

// Too big for the limit: say so in the same shape as the other refusals.
app.use((err: { type?: string } | undefined, _req: Request, res: Response, next: (e?: unknown) => void) => {
  if (err?.type === 'entity.too.large') return fail(res, 413, 'sheet', { sheet: 'tooBig' });
  if (err) return fail(res, 400, 'badRequest');
  next();
});

app.use('/api', (_req, res) => fail(res, 404, 'notFound'));

if (existsSync(WEB_DIST)) {
  app.use(express.static(WEB_DIST));
  app.get('/', (_req, res) => res.redirect('/host/'));
} else {
  app.get('/', (_req, res) => res.type('text').send('The pages are not built yet. Run "npm run build", or use "npm run dev".'));
}

const server = createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (ws, req) => {
  const outside = viaTunnel(req.headers);
  const local = !outside && isLoopback(req.socket.remoteAddress);
  const protocols = req.headers['sec-websocket-protocol']?.split(/,\s*/);
  if (outside || req.url !== '/ws') { ws.close(4003); return; }
  if (!local || protocols) {
    try {
      const slot = protocols?.[0] === 'staff' && protocols.length === 2 ? access().authenticate(protocols[1]) : undefined;
      if (!slot) { ws.close(4003); return; }
      staffSockets.set(ws, slot.invite);
    } catch { ws.close(1011); return; }
  }
  sockets.add(ws);
  const drop = () => { sockets.delete(ws); staffSockets.delete(ws); };
  ws.on('close', drop);
  ws.on('error', drop);
});

// A second copy would otherwise end with a raw stack trace. The desktop shell shows it in a window.
function onServerError(err: NodeJS.ErrnoException) {
  if (err.code === 'EADDRINUSE') console.error(`Port ${PORT} is already in use. Another Court Flow is probably still running.`);
  else console.error(err);
  const fatal = (globalThis as { __cfFatal?: (e: Error) => void }).__cfFatal;
  if (fatal) fatal(err); else process.exit(1);
}
server.on('error', onServerError);
wss.on('error', onServerError);

server.listen(PORT, '0.0.0.0', () => {
  const address = server.address();
  console.log(`Court Flow ${APP_VERSION} on http://localhost:${address && typeof address === 'object' ? address.port : PORT}/  data: ${DATA_DIR}`);
});
