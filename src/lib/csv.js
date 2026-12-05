// CSV version of an exported section. Phones (Chrome on Android) refuse to share .xlsx files from a web app
// but do share .csv, which Excel, Google Sheets and Numbers open directly.
import { round2 } from './util'

// Excel would run a cell that starts with = + - @ as a formula, so such text gets a leading apostrophe
// (a plain number like -5 is fine).
const dangerous = (s) => /^[=@\t\r]/.test(s) || (/^[+-]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s))
const quote = (s) => (/[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

export function csvCell(col, v) {
  if (v === '' || v == null) return ''
  if (col.type === 'money') return round2(v).toFixed(2)
  if (col.type === 'percent') return `${(v * 100).toFixed(1)}%`
  if (col.type === 'int') return String(Math.round(v))
  const s = String(v)
  return quote(dangerous(s) ? `'${s}` : s)
}

/** One section → CSV text (UTF-8 with a byte-order mark so Excel reads ₹, Tamil, Hindi… correctly). */
export function sectionToCsv(section) {
  const line = (cells) => cells.join(',')
  const lines = [line(section.columns.map((c) => quote(c.label)))]
  for (const r of section.rows) lines.push(line(section.columns.map((c, i) => csvCell(c, r[i]))))
  if (section.totals) lines.push(line(section.columns.map((c, i) => csvCell(c, section.totals[i]))))
  return `\uFEFF${lines.join('\r\n')}\r\n`
}

const slug = (s) => s.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'sheet'

/** [{ name, text }] — one CSV file per section. */
export const csvFiles = (sections, stem) => sections.map((s) => ({ name: `${stem}-${slug(s.title)}.csv`, text: sectionToCsv(s) }))
