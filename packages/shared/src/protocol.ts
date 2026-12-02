// What the host's pages and the server say to each other.
//   GET  /api/state                -> StateReply
//   POST /api/act    ActRequest    -> StateReply | ErrorReply (409 when someone else changed it first)
//   GET  /api/files                -> FilesReply
//   POST /api/files/new  { keepSettings }
//   POST /api/files/open { file }
//   POST /api/import/read?name=<file name>  (the file's bytes)  -> SheetsReply
//   GET  /api/import/learned       -> LearnedReply      POST the same to add to it
//   WS   /ws  server -> page: { t: 'changed', rev } after every change, so other open pages fetch it
import type { Action, Refusal, State } from './state.ts';
import type { Field } from './import.ts';
import type { Category } from './categories.ts';
import type { Day } from './settings.ts';

export interface StateReply {
  app: string;          // version
  file: string;         // the record's file name
  rev: number;          // how many actions the state holds
  skipped: number;      // actions in the record that no longer apply (shown as a warning)
  state: State;
}

export interface ActRequest {
  /** The rev the page's state was at. If the server has moved on, the action is refused as stale. */
  base: number;
  action: Action;
}

export type ErrorCode = 'stale' | 'invalid' | 'unknown' | 'localOnly' | 'notFound' | 'badRequest' | 'disk' | 'sheet';
export type SheetErrorCode = 'xls' | 'unknown' | 'damaged' | 'empty' | 'tooBig';
export interface ErrorReply { error: ErrorCode; refusal?: Refusal; reply?: StateReply; sheet?: SheetErrorCode }

export interface SheetsReply { sheets: { name: string; rows: string[][] }[]; encoding?: string }
/** Headings matched to fields in earlier imports, kept across tournaments. */
export interface LearnedReply { learned: Record<string, Field> }

/** GET /api/files/categories?file=<record>: another tournament's categories and days. */
export interface CategoriesReply { categories: Category[]; days: Day[] }

export interface FileInfo { file: string; name: string; startedAt: string; current: boolean }
export interface FilesReply { files: FileInfo[] }

export type Push = { t: 'changed'; rev: number; file: string };
