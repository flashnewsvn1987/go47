/** CSV an toàn cho Excel: escape dấu ngoặc kép và chặn công thức (CSV injection: =, +, -, @, tab, CR đầu ô). */
export function csvCell(v: unknown): string {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
/** BOM UTF-8 để Excel hiển thị đúng tiếng Việt. */
export const toCsv = (header: string[], rows: unknown[][]) => '\uFEFF' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
