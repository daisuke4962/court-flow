// What the host's pages and the server say to each other.
//   GET  /api/state                -> StateReply
//   POST /api/act    ActRequest    -> StateReply | ErrorReply (409 when someone else changed it first)
//   GET  /api/files                -> FilesReply
//   GET  /api/files/timing?file=   -> TimingReply
//   POST /api/files/new  { keepSettings }
//   POST /api/files/open { file }
//   POST /api/import/read?name=<file name>  (the file's bytes)  -> SheetsReply
//   GET  /api/import/learned       -> LearnedReply      POST the same to add to it
//   WS   /ws  server -> page: { t: 'changed', rev } after every change, so other open pages fetch it
//
// Staff: POST /api/staff/pair once to bind a QR invitation to a browser-generated credential.
//   GET  /api/staff/state and POST /api/staff/act use Authorization: Bearer <invite>.<secret>
//   WS   /ws offers protocols ["staff", "<invite>.<secret>"]. Only "staff" is echoed.
// On this PC only:
//   GET  /api/devices              -> DevicesReply      POST /api/devices/newKey DeviceChange -> DevicesReply
//   GET  /api/devices/qr?text=     -> an SVG QR code
//   GET  /api/tunnel               -> TunnelReply       POST /api/tunnel { on } -> TunnelReply
//   GET  /api/backup               -> BackupReply       POST /api/backup { dir } -> BackupReply   POST /api/backup/now
//   GET  /api/backup/drives        -> { drives: BackupDrive[] }
//   POST /api/files/import?name=   (a record's bytes)  -> ImportRecordReply
//   POST /api/files/practice { day, start } -> StateReply (a practice copy of the open record, opened)
//   POST /api/files/trash { file }  -> FilesReply (a practice copy put aside)
//
// View-only pages (monitors, phones; from this PC, the venue's network or the outside link):
//   GET  /api/public/state?rev=&file=  -> PublicReply, or 204 while the tournament has not changed
//   GET  /api/public/referees?n=        -> RefFeedReply (for Referee Flow; the venue's network only, not the outside link)
import type { CarriedTimes } from './timing.ts';
import type { Action, Refusal, State } from './state.ts';
import type { Field } from './import.ts';
import type { Category } from './categories.ts';
import type { Day } from './settings.ts';
import type { RefFeed } from './refereeFeed.ts';

export interface StateReply {
  app: string;          // version
  file: string;         // the record's file name
  rev: number;          // how many actions the state holds
  skipped: number;      // actions in the record that no longer apply (shown as a warning)
  state: State;
  /** Set while a practice copy is open: everything in it is practice, and its clock runs from `start`. */
  practice?: PracticeInfo | null;
}

/**
 * A practice copy: `of` is the record it was copied from, `start` the time of day its clock starts at
 * (seconds), `offset` what is added to the real clock (seconds) so that it does.
 */
export interface PracticeInfo { of: string; start: number; offset: number }

export interface ActRequest {
  /** The rev the page's state was at. If the server has moved on, the action is refused as stale. */
  base: number;
  action: Action;
}

export type ErrorCode = 'stale' | 'invalid' | 'unknown' | 'localOnly' | 'notFound' | 'badRequest' | 'disk' | 'sheet' | 'forbidden' | 'hqOnly' | 'wrongRole'
  | 'backupBad' | 'backupOwn' | 'backupUnwritable' | 'notRecord' | 'notPractice';

/** The state for a staff device, with the server's time of day (seconds from midnight) to set its clock by. */
export interface StaffReply extends StateReply { now: number; role: StaffRole; device: string }
/** Courts start at zero like Bout.court. Reception desks start at one, including an unsplit day. */
export type StaffRole = { kind: 'court'; court: number } | { kind: 'reception'; desk: number }
  | { kind: 'waiting' } | { kind: 'awards' };
export interface StaffDevice { device: string; invite: string; role: StaffRole; paired: boolean }
export type DeviceChange = { file: string } & ({ op: 'reset' } | { op: 'add' | 'replace' | 'remove'; invite: string });

/**
 * A change from a staff device, subject to its assigned role. Devices work side by side on different
 * courts, so there is no rev to match; instead a result or score names the one it replaces (its `at`, or
 * null for none) and is refused as stale if that has changed meanwhile.
 */
export interface StaffActRequest { action: Action; prev?: number | null }

export const STAFF_ACTIONS = ['result', 'resultRemoved', 'score', 'arrived', 'checkin', 'awarded', 'call', 'callState'] as const;

export interface DevicesReply {
  file: string;
  devices: StaffDevice[];
  port: number;
  /** This PC's addresses on the network, the one most likely to work first. */
  addresses: { address: string; label: string; primary: boolean }[];
}
export type SheetErrorCode = 'xls' | 'unknown' | 'damaged' | 'empty' | 'tooBig';
export interface ErrorReply { error: ErrorCode; refusal?: Refusal; reply?: StateReply; sheet?: SheetErrorCode }

export interface SheetsReply { sheets: { name: string; rows: string[][] }[]; encoding?: string }
/** Headings matched to fields in earlier imports, kept across tournaments. */
export interface LearnedReply { learned: Record<string, Field> }

/** GET /api/files/categories?file=<record>: another tournament's categories and days. */
export interface CategoriesReply { categories: Category[]; days: Day[] }
/** How long bouts and performances really took at a tournament (see timing.ts). */
export interface TimingReply { times: CarriedTimes }

export interface FileInfo { file: string; name: string; startedAt: string; current: boolean; practice?: boolean }
export interface FilesReply { files: FileInfo[] }

export type Push = { t: 'changed'; rev: number; file: string };

/**
 * The tournament for view-only pages (see publicState), with the server's time of day, whether names are
 * in it, and how often to ask again (seconds).
 */
export interface PublicReply { app: string; file: string; rev: number; now: number; names: boolean; poll: number; practice?: boolean; state: State }

export type TunnelState = 'off' | 'starting' | 'up' | 'error';
/** The link from outside the venue. error: 'missing' (no cloudflared) | 'spawn' | 'exited' | 'timeout'. */
export interface TunnelReply { state: TunnelState; url: string | null; error: string | null }

/**
 * The second copy of the record. off: no folder chosen; pending: a change waits to be copied; ok: the
 * copy holds every change; error: the last copy failed (stick pulled out, full) and is tried again.
 */
export interface BackupReply { dir: string; state: 'off' | 'pending' | 'ok' | 'error'; at: string | null; file: string | null; error: string | null }
/** The folder made on the chosen drive. */
export const BACKUP_FOLDER_NAME = 'CourtFlow-backup';
export interface BackupDrive { root: string; free: number; total: number; system: boolean }
/** A record taken in from a backup: saved under its own name, or a new one when that name is taken by a different record. */
export interface ImportRecordReply { file: string; renamed: boolean; same: boolean }

/** Each court's bouts to come, for Referee Flow (see refereeFeed.ts), with the server's time of day (seconds). */
export interface RefFeedReply extends RefFeed { app: string; file: string; rev: number; now: number; practice: boolean }
