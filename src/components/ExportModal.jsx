import { useMemo, useState } from 'react'
import { FileDown, FileSpreadsheet, FileText, Share2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { NONE_ID, availableKinds, buildReport, presetRange, reportFileStem } from '../lib/exporter'
import { XLSX_MIME, buildXlsx } from '../lib/xlsx'
import { buildReportPdf } from '../lib/exportPdf'
import { canShareFiles, shareFiles, shareOrDownloadFile } from '../lib/pdfKit'
import { csvFiles } from '../lib/csv'
import { Modal } from './ui'

const PERIODS = [['month', 'This month'], ['last', 'Last month'], ['year', 'This year'], ['all', 'All time'], ['custom', 'Custom']]
const same = (a, b) => (!a && !b) || (a && b && a.from === b.from && a.to === b.to)

/** Pick what to export (several things at once), which categories, the period and the file type. */
export default function ExportModal({ initial = {}, onClose }) {
  const { data, isLocal } = useApp()
  const kinds = useMemo(() => availableKinds(data, isLocal), [data, isLocal])
  const [picked, setPicked] = useState(() => {
    const want = (initial.kinds || ['expense', 'income']).filter((id) => kinds.some((k) => k.id === id))
    return want.length ? want : [kinds[0].id]
  })
  const [period, setPeriod] = useState(() => {
    if (!('range' in initial)) return 'month'
    return ['month', 'last', 'year', 'all'].find((k) => same(presetRange(k), initial.range)) || 'custom'
  })
  const [custom, setCustom] = useState(() => ({ from: initial.range?.from || presetRange('month').from, to: initial.range?.to || presetRange('month').to }))
  const [cats, setCats] = useState(null) // null = all categories
  const [format, setFormat] = useState('xlsx')
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')

  const range = period === 'custom' ? (custom.from <= custom.to ? custom : { from: custom.to, to: custom.from }) : presetRange(period)
  const sel = useMemo(() => ({ kinds: picked, range, categoryIds: cats }), [picked, period, custom, cats]) // eslint-disable-line react-hooks/exhaustive-deps
  const report = useMemo(() => buildReport(data, sel), [data, sel])

  const info = (id) => kinds.find((k) => k.id === id)
  const needsRange = picked.some((id) => info(id)?.needsRange)
  const needsCats = picked.some((id) => info(id)?.needsCategories)
  const wantExpense = picked.includes('expense') || picked.includes('categories')
  const wantIncome = picked.includes('income') || picked.includes('categories')
  const hasOrphans = data.transactions.some((t) => (t.type === 'expense' || t.type === 'income') && !data.categories.some((c) => c.id === t.categoryId))

  const toggleKind = (id) => setPicked((p) => (p.includes(id) ? (p.length > 1 ? p.filter((x) => x !== id) : p) : [...p, id]))
  const toggleCat = (id) =>
    setCats((cur) => {
      const next = cur ? (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]) : [id]
      return next.length ? next : null // nothing selected = all again
    })
  const catChip = (c) => <button key={c.id} type="button" aria-pressed={!!cats?.includes(c.id)} className={`chip ${cats?.includes(c.id) ? 'on' : ''}`} onClick={() => toggleCat(c.id)}>{c.icon} {c.name}</button>

  // Chrome on Android won't share .xlsx from a web app (it allows PDF, CSV, images, text…). Share then sends CSV files.
  const xlsxShareable = useMemo(() => canShareFiles([new File([''], 'a.xlsx', { type: XLSX_MIME })]), [])
  const shareAsCsv = format === 'xlsx' && !xlsxShareable

  const run = async (share) => {
    setBusy(share ? 'share' : 'download')
    setMsg('')
    try {
      if (share && shareAsCsv) {
        const files = csvFiles(report.sections, reportFileStem(sel)).map((f) => new File([f.text], f.name, { type: 'text/csv' }))
        const r = await shareFiles(files, 'PocketZen export')
        if (r === 'shared') return setMsg(`Shared ${files.length} CSV file${files.length > 1 ? 's' : ''}. Excel and Google Sheets open CSV files.`)
        if (r === 'cancelled') return
        // this phone can't share files at all: save the workbook instead
      }
      const blob = format === 'xlsx' ? new Blob([buildXlsx(report.sections, report.meta)], { type: XLSX_MIME }) : await buildReportPdf(report.sections, report.meta)
      const r = await shareOrDownloadFile(blob, `${reportFileStem(sel)}.${format}`, { share })
      setMsg(r === 'shared' ? 'Shared.' : r === 'downloaded' ? `Saved ${reportFileStem(sel)}.${format} to your downloads.` : '')
    } catch {
      setMsg('Could not create the file. Please try again.')
    } finally {
      setBusy('')
    }
  }

  const empty = report.rowCount === 0
  return (
    <Modal title="Export" onClose={onClose}
      footer={
        <div className="stack" style={{ gap: 8 }}>
          {msg && <div className="note-box" role="status">{msg}</div>}
          <div className="row">
            <button className="btn primary" style={{ flex: 1 }} disabled={!!busy || empty} onClick={() => run(false)}><FileDown size={16} /> {busy === 'download' ? 'Preparing…' : 'Download'}</button>
            {typeof navigator !== 'undefined' && navigator.share && <button className="btn ghost" style={{ flex: 1 }} disabled={!!busy || empty} onClick={() => run(true)}><Share2 size={16} /> {busy === 'share' ? 'Preparing…' : shareAsCsv ? 'Share as CSV' : 'Share'}</button>}
          </div>
        </div>
      }>
      <div className="stack">
        <div className="field">
          <label>What to export (pick one or more)</label>
          <div className="chips">
            {kinds.map((k) => <button key={k.id} type="button" aria-pressed={picked.includes(k.id)} className={`chip ${picked.includes(k.id) ? 'on' : ''}`} onClick={() => toggleKind(k.id)}>{k.icon} {k.label}</button>)}
          </div>
        </div>

        {needsRange && (
          <div className="field">
            <label>Period</label>
            <div className="chips">{PERIODS.map(([k, l]) => <button key={k} type="button" className={`chip ${period === k ? 'on' : ''}`} onClick={() => setPeriod(k)}>{l}</button>)}</div>
            {period === 'custom' && (
              <div className="grid-2" style={{ gap: 10, marginTop: 6 }}>
                <input type="date" className="input" aria-label="From date" value={custom.from} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, from: e.target.value }))} />
                <input type="date" className="input" aria-label="To date" value={custom.to} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, to: e.target.value }))} />
              </div>
            )}
          </div>
        )}

        {needsCats && (
          <div className="field">
            <label>Categories {cats ? `(${cats.length} selected)` : '(all)'}</label>
            <div className="chips">
              <button type="button" aria-pressed={!cats} className={`chip ${!cats ? 'on' : ''}`} onClick={() => setCats(null)}>All categories</button>
            </div>
            {wantExpense && <div className="chips" style={{ marginTop: 6 }}>{data.categories.filter((c) => c.type === 'expense').map(catChip)}</div>}
            {wantIncome && <div className="chips" style={{ marginTop: 6 }}>{data.categories.filter((c) => c.type === 'income').map(catChip)}</div>}
            {hasOrphans && <div className="chips" style={{ marginTop: 6 }}><button type="button" aria-pressed={!!cats?.includes(NONE_ID)} className={`chip ${cats?.includes(NONE_ID) ? 'on' : ''}`} onClick={() => toggleCat(NONE_ID)}>🧾 Uncategorized</button></div>}
            <span className="muted" style={{ fontSize: 11.5 }}>Tap several categories to export just those. Tap "All categories" to start over.</span>
          </div>
        )}

        <div className="field">
          <label>File type</label>
          <div className="seg full">
            <button className={format === 'xlsx' ? 'on' : ''} onClick={() => setFormat('xlsx')}><FileSpreadsheet size={15} style={{ verticalAlign: '-3px' }} /> Excel</button>
            <button className={format === 'pdf' ? 'on' : ''} onClick={() => setFormat('pdf')}><FileText size={15} style={{ verticalAlign: '-3px' }} /> PDF</button>
          </div>
          <span className="muted" style={{ fontSize: 11.5 }}>{format === 'xlsx' ? `An .xlsx workbook with one sheet per item. Opens in Excel, Google Sheets and phone spreadsheet apps.${shareAsCsv && typeof navigator !== 'undefined' && navigator.share ? ' Your browser cannot share .xlsx files, so Share sends CSV files (one per item) that Excel opens. Download gives the .xlsx workbook.' : ''}` : 'A formatted report with one table per item, ready to print or share.'}</span>
        </div>

        <div className={`note-box ${empty ? 'warn' : ''}`} role="status">
          {empty
            ? 'Nothing to export for these choices. Try another period or category.'
            : `${report.rowCount} ${report.rowCount === 1 ? 'row' : 'rows'} in ${report.sections.length} ${format === 'xlsx' ? (report.sections.length === 1 ? 'sheet' : 'sheets') : (report.sections.length === 1 ? 'table' : 'tables')}${report.meta.summary?.expense != null ? ` · expenses ${report.meta.summary.expense.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ''}`}
        </div>
      </div>
    </Modal>
  )
}

/** Small icon button for a page header: opens the export screen with that page's data pre-selected. */
export function ExportButton({ initial }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="icon-btn" aria-label="Export to Excel or PDF" title="Export to Excel or PDF" onClick={() => setOpen(true)}><FileDown size={17} /></button>
      {open && <ExportModal initial={initial} onClose={() => setOpen(false)} />}
    </>
  )
}
