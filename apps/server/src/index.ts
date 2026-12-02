// The organiser's PC runs this server. It holds the tournament, writes every change to the record on
// disk before confirming it (store.ts), and serves the pages.
//
// Stability comes before speed: one change at a time, checked before it is written, written before it
// is applied; a page whose view is out of date is told so instead of overwriting someone else's change.
import express, { type Request, type Response } from 'express';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  apply, check, FIELDS, initialState, replay,
  type Action, type ActRequest, type CategoriesReply, type ErrorCode, type ErrorReply, type Field, type FilesReply, type LearnedReply, type Push,
  type SheetsReply, type State, type StateReply,
} from '@court-flow/shared';
import { Store, lastName, readOther } from './store.ts';
import { readSheets, SheetReadError } from './sheet.ts';

const PORT = Number(process.env.CF_PORT || process.env.PORT || 8790);
// Bundled into the desktop app there is no import.meta; everything it needs comes from the environment.
const HERE = import.meta.url ? dirname(fileURLToPath(import.meta.url)) : process.cwd();
const ROOT = join(HERE, '..', '..', '..');
const WEB_DIST = process.env.CF_WEB_DIST || join(ROOT, 'apps', 'web', 'dist');
const DATA_DIR = process.env.CF_DATA_DIR || join(ROOT, 'data');
const APP_VERSION = process.env.CF_APP_VERSION || readVersion() || 'dev';
function readVersion(): string | null {
  try { return JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version ?? null; } catch { return null; }
}

// A long day must not end on one unexpected error: log it and carry on. Every change is already on
// disk, so the worst case is one refused request.
process.on('uncaughtException', e => console.error('uncaught:', e));
process.on('unhandledRejection', e => console.error('unhandled rejection:', e));

const store = new Store(DATA_DIR);
let state: State = initialState();
let rev = 0;
let skipped = 0;

function load() {
  const r = store.read();
  const out = replay(r.actions);
  state = out.state;
  rev = r.actions.length;
  skipped = out.skipped + r.damaged;
  if (r.newer) console.warn(`record: ${store.name} was written by a newer version of the app`);
  if (skipped) console.warn(`record: ${skipped} line(s) of ${store.name} could not be applied`);
  console.log(`record: ${store.name}, ${rev} action(s)`);
}
load();

const reply = (): StateReply => ({ app: APP_VERSION, file: store.name, rev, skipped, state });

// ---------- pages that are open ----------

const sockets = new Set<WebSocket>();
function broadcast() {
  const msg = JSON.stringify({ t: 'changed', rev, file: store.name } satisfies Push);
  for (const ws of sockets) if (ws.readyState === WebSocket.OPEN) ws.send(msg);
}

// ---------- http ----------

const isLoopback = (a: string | undefined) => !!a && (a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '10mb' }));

// The organiser's pages answer only on this PC. (Staff devices and the public pages come in a later stage.)
app.use((req, res, next) => {
  if (isLoopback(req.socket.remoteAddress)) return next();
  res.status(404).end();
});

const fail = (res: Response, status: number, error: ErrorCode, extra: Omit<ErrorReply, 'error'> = {}) =>
  res.status(status).json({ error, ...extra } satisfies ErrorReply);

app.get('/api/health', (_req, res) => { res.json({ ok: true, app: APP_VERSION }); });
app.get('/api/state', (_req, res) => { res.json(reply()); });

app.post('/api/act', (req: Request, res: Response) => {
  const body = req.body as Partial<ActRequest>;
  if (!body || typeof body.base !== 'number' || !body.action || typeof body.action !== 'object') return fail(res, 400, 'badRequest');
  if (body.base !== rev) return fail(res, 409, 'stale', { reply: reply() });
  const refusal = check(state, body.action);
  if (refusal) return fail(res, 400, refusal.code, { refusal });
  try {
    store.append(rev + 1, body.action);
  } catch (e) {
    console.error('record: write failed', e);
    return fail(res, 500, 'disk');
  }
  state = apply(state, body.action);
  rev++;
  res.json(reply());
  broadcast();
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

app.post('/api/files/open', (req, res) => {
  const name = String(req.body?.file ?? '');
  if (!store.open(name)) return fail(res, 404, 'notFound');
  load();
  res.json(reply());
  broadcast();
});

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
  if (!isLoopback(req.socket.remoteAddress)) { ws.close(); return; }
  sockets.add(ws);
  ws.on('close', () => sockets.delete(ws));
  ws.on('error', () => sockets.delete(ws));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Court Flow ${APP_VERSION} on http://localhost:${PORT}/  data: ${DATA_DIR}`);
});
