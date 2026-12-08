// <!-- AGENT: BACKEND -->
/**
 * One CSV cell: always quoted, and values a spreadsheet would run as a formula
 * (= + - @, tab, carriage return) are prefixed with ' so they stay text.
 */
export function csvCell(value: unknown): string {
  let text = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function csvRow(values: unknown[]): string {
  return values.map(csvCell).join(',');
}
