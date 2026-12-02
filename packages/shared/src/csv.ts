// CSV for Excel: UTF-8 with a byte-order mark (so Excel does not garble Japanese), CRLF line ends,
// and cells quoted when they need it.
//
// A cell that Excel would read as a formula (starting with =, + or @, or - followed by a letter) gets a
// leading apostrophe, so a name typed as "=..." on an entry sheet cannot run anything when opened.
// "-30kg" and negative numbers are left alone.

export const BOM = '﻿';

export function csvCell(v: string | number | null | undefined): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+@\t\r]/.test(s) || /^-[^\d.]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return BOM + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** A file name without characters Windows refuses. */
export function safeFileName(s: string): string {
  return s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || 'court-flow';
}
