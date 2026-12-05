// PDF version of an exported report (same sections the Excel file gets).
import { Doc, GREEN, INK, M, MUTED, RED, W, finishPdf, loadImage, logoUrl } from './pdfKit'
import { money } from './util'

const dmy = (s) => new Date(s + 'T00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

const WEIGHT = { text: 3, date: 2.1, money: 2.5, int: 1.4, percent: 1.5 }

/** How a raw cell value is written in the PDF. */
export function formatCell(col, v) {
  if (v === '' || v == null) return ''
  if (col.type === 'money') return money(v)
  if (col.type === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(v) ? dmy(v) : String(v)
  if (col.type === 'percent') return `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`
  if (col.type === 'int') return String(Math.round(v))
  return String(v)
}

const statusColor = (v) => (v === 'Overdue' ? RED : v === 'Settled' || v === 'Completed' ? GREEN : INK)

/** Tables with many columns don't fit an A4 row, so each item becomes a small card of labelled fields. */
function sectionCards(doc, section) {
  const cols = section.columns
  const per = 3
  const gap = 10
  const cw = (W - 2 * M - gap * (per - 1)) / per
  const field = (c, v) => ({ label: c.label, text: formatCell(c, v), color: c.key === 'status' ? statusColor(v) : INK })
  const items = section.rows.map((r) => ({ title: formatCell(cols[0], r[0]) || '—', vals: cols.slice(1).map((c, i) => field(c, r[i + 1])) }))
  if (section.totals) items.push({ title: 'Total', total: true, vals: cols.slice(1).map((c, i) => field(c, section.totals[i + 1])).filter((v) => v.text) })
  if (!items.length) {
    doc.table([{ w: 1 }], ['Result'], [[{ t: 'Nothing to show for these choices.', color: MUTED }]])
    return
  }
  for (const it of items) {
    const wrapped = it.vals.map((v) => doc.wrap(v.text || '—', cw - 10, 11.5, '700').slice(0, 2))
    const gridRows = Math.ceil(it.vals.length / per)
    const rowH = Array.from({ length: gridRows }, (_, r) => 18 + 14 * Math.max(...wrapped.slice(r * per, r * per + per).map((l) => l.length)))
    const h = 32 + rowH.reduce((a, b) => a + b, 0) + 4
    doc.need(h + 10)
    const c = doc.ctx
    c.fillStyle = it.total ? '#e3f4f2' : '#f6fbfa'
    c.beginPath()
    c.roundRect(M, doc.y, W - 2 * M, h, 10)
    c.fill()
    doc.text(it.title, M + 12, doc.y + 21, { size: 12.5, weight: '800' })
    let gy = doc.y + 32
    for (let r = 0; r < gridRows; r += 1) {
      for (let k = 0; k < per; k += 1) {
        const i = r * per + k
        if (i >= it.vals.length) break
        const x = M + 12 + k * ((W - 2 * M - 24 + gap) / per)
        doc.text(it.vals[i].label, x, gy + 10, { size: 9.5, weight: '600', color: MUTED })
        wrapped[i].forEach((ln, li) => doc.text(ln, x, gy + 25 + li * 14, { size: 11.5, weight: '700', color: it.vals[i].color }))
      }
      gy += rowH[r]
    }
    doc.y += h + 8
  }
}

function sectionTable(doc, section) {
  const cols = section.columns
  const widths = cols.map((c) => {
    const base = WEIGHT[c.type] || 3
    return c.key === 'note' ? base * 1.6 : base
  })
  const spec = cols.map((c, i) => ({ w: widths[i], align: c.type === 'text' || c.type === 'date' ? 'left' : 'right' }))
  const head = cols.map((c) => c.label)
  const rows = section.rows.map((r) =>
    r.map((v, i) => {
      const c = cols[i]
      const t = formatCell(c, v)
      if (c.key === 'status') return { t, weight: '700', color: statusColor(v) }
      return t
    }),
  )
  if (section.totals) rows.push(section.totals.map((v, i) => ({ t: formatCell(cols[i], v), weight: '800' })))
  if (!rows.length) {
    doc.table([{ w: 1 }], ['Result'], [[{ t: 'Nothing to show for these choices.', color: MUTED }]])
    return
  }
  doc.table(spec, head, rows)
}

/** sections + meta from exporter.buildReport(); resolves to a PDF Blob. */
export async function buildReportPdf(sections, meta) {
  const doc = new Doc()
  const logo = await loadImage(logoUrl)
  const ctx = doc.ctx

  const g = ctx.createLinearGradient(0, 0, W, 110)
  g.addColorStop(0, '#8fe69a')
  g.addColorStop(0.55, '#1ccbb0')
  g.addColorStop(1, '#03a7c3')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, 110)
  const lw = logo ? 48 * (logo.width / logo.height) : 0
  if (logo) ctx.drawImage(logo, M, 24, lw, 48)
  doc.text('PocketZen', M + lw + 14, 50, { size: 24, weight: '800', color: '#04323d' })
  doc.text('Your Money. Your Control.', M + lw + 14, 70, { size: 12, weight: '600', color: '#04323d' })
  doc.text(sections.length === 1 ? sections[0].title : 'Report', W - M, 46, { size: 18, weight: '800', color: '#04323d', align: 'right' })
  doc.text(meta.rangeText, W - M, 66, { size: 11, weight: '600', color: '#04323d', align: 'right' })
  doc.text(`Exported ${dmy(meta.generatedAt)}`, W - M, 84, { size: 10.5, color: '#04323d', align: 'right' })
  doc.y = 134

  if (meta.summary) {
    const s = meta.summary
    const tiles = [['Total spent', s.expense], ['Total income', s.income], ['Net', s.net]].filter(([, v]) => v != null)
    const gap = 12
    const bw = (W - 2 * M - gap * (tiles.length - 1)) / tiles.length
    tiles.forEach(([label, v], i) => {
      const x = M + i * (bw + gap)
      ctx.fillStyle = '#eef8f6'
      ctx.beginPath()
      ctx.roundRect(x, doc.y, bw, 56, 12)
      ctx.fill()
      doc.text(label, x + 12, doc.y + 22, { size: 10.5, weight: '700', color: MUTED })
      doc.text(money(v), x + 12, doc.y + 44, { size: 16, weight: '800', color: label === 'Net' ? (v < 0 ? RED : GREEN) : INK })
    })
    doc.y += 68
  }

  for (const section of sections) {
    // title, a muted line with the period / filters, then a rule
    doc.need(section.columns.length > 7 ? 190 : 115) // keep a heading together with its first row
    doc.y += 14
    doc.text(section.title, M, doc.y + 14, { size: 15, weight: '700', color: '#07404d' })
    if (section.subtitle) doc.text(section.subtitle, M, doc.y + 33, { size: 10.5, color: MUTED })
    doc.ctx.fillStyle = '#d8ece9'
    doc.ctx.fillRect(M, doc.y + 41, W - 2 * M, 1.5)
    doc.y += 54
    if (section.columns.length > 7) sectionCards(doc, section)
    else sectionTable(doc, section)
  }

  return finishPdf(doc)
}
