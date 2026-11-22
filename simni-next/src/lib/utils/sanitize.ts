/**
 * SIMNI Sanitization & Security Utilities (Phase 7)
 */

/**
 * Escapes HTML control characters (&, <, >, ", ') to prevent XSS injection in generated HTML.
 * Preserves normal characters like '/' in plain text contexts.
 */
export function sanitizeHTML(input: string | number | undefined | null): string {
  if (input === null || input === undefined) return '';
  const str = String(input);
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

/**
 * Escapes CSV cells to prevent CSV / Spreadsheet formula injection and delimiter corruption.
 * 1. Converts to string.
 * 2. If starts with formula trigger (=, +, -, @, \t, \r), prefixes with single quote ('),
 *    unless value is a pure valid numeric literal (e.g. grade 0-100 or negative number).
 * 3. Removes dangerous control characters except \n.
 * 4. Doubles internal double quotes (") and wraps in quotes ("...").
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) {
    return '""';
  }

  // Pure valid numbers:
  if (typeof value === 'number' && !Number.isNaN(value)) {
    return `"${value}"`;
  }

  let str = String(value);

  // Pure numeric check: valid positive or negative decimal/integer
  const isPureNumber = /^-?\d+(\.\d+)?$/.test(str.trim());

  // Remove control characters (ASCII 0x00-0x08, 0x0B, 0x0C, 0x0E-0x1F, 0x7F) except \n
  str = str.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');

  // Prefix formula triggers with single quote ' if not a pure number
  if (!isPureNumber && (/^[=+\-@\t\r]/.test(str) || /^[=+\-@\t\r]/.test(str.trimStart()))) {
    str = `'${str}`;
  }

  // Double quotes and wrap in quotes
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

/**
 * Sanitizes cell values written to ExcelJS worksheets to prevent Spreadsheet Formula Injection.
 * If a string value starts with a formula trigger (=, +, -, @, \t, \r), even after leading whitespace/newlines,
 * prefixes it with a single quote ('), while leaving numbers, booleans, and safe strings untouched.
 */
export function sanitizeSpreadsheetCell<T>(val: T): T {
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  const isPureNumber = /^-?\d+(\.\d+)?$/.test(trimmed);
  if (
    !isPureNumber &&
    trimmed !== '-' &&
    (/^[=+\-@\t\r]/.test(val) || /^[=+\-@\t\r]/.test(val.trimStart()))
  ) {
    return `'${val}` as unknown as T;
  }
  return val;
}

export const sanitizeExcelValue = sanitizeSpreadsheetCell;

/**
 * Sanitizes download filenames to prevent path traversal and header corruption.
 * Removes forbidden characters [/\\?%*:|"<> ] and limits length to max 100 characters.
 */
export function sanitizeFilename(filename: string, maxLength = 100): string {
  if (!filename || typeof filename !== 'string') return 'dokumen';
  const cleaned = filename
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/[^a-zA-Z0-9._-]/g, '');
  return cleaned.slice(0, maxLength) || 'dokumen';
}
