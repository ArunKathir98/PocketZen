import { useEffect, useMemo, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, Check, CheckSquare, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { useApp } from '../lib/store'
import { txCategoryIds, groupByDay, inRange, periodLabel, periodRange, shiftCursor, summarize } from '../lib/calc'
import { fmtDay, fmtTime, money, toDateStr } from '../lib/util'
import AddSheet from '../components/AddSheet'
import { ExportButton } from '../components/ExportModal'
import { useDialog } from '../components/dialog'
import { pushLayer } from '../lib/backStack'
import { Empty } from '../components/ui'

const MODES = [['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly']]

export default function Records() {
  const { data, removeMany } = useApp()
  const { confirm } = useDialog()
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState(() => new Set())
  const [mode, setMode] = useState('month')
  const [cursor, setCursor] = useState(() => new Date())
  const [sheet, setSheet] = useState(null) // null | {} | tx

  const range = useMemo(() => periodRange(mode, cursor), [mode, cursor])
  const txs = useMemo(() => data.transactions.filter((t) => inRange(t, range)), [data.transactions, range])
  const sum = useMemo(() => summarize(txs), [txs])
  const groups = useMemo(() => groupByDay(txs), [txs])

  const cat = (id) => data.categories.find((c) => c.id === id)
  const acc = (id) => data.accounts.find((a) => a.id === id)

  // selection only ever refers to what is on screen: changing period clears it
  useEffect(() => setSelected(new Set()), [range.from, range.to])
  const chosen = useMemo(() => txs.filter((t) => selected.has(t.id)), [txs, selected])
  const chosenSum = useMemo(() => summarize(chosen), [chosen])
  const allChosen = txs.length > 0 && chosen.length === txs.length

  // "select by category": every category (and transfers) that has records in this period
  const groupsByCat = useMemo(() => {
    const m = new Map()
    for (const t of txs) {
      const keys = t.type === 'transfer' ? ['__transfer'] : txCategoryIds(t).filter((id) => cat(id))
      for (const key of keys.length ? keys : ['__none']) {
        if (!m.has(key)) m.set(key, [])
        m.get(key).push(t.id)
      }
    }
    return [...m.entries()].map(([key, ids]) => {
      const c = cat(key)
      return { key, ids, name: key === '__transfer' ? 'Transfers' : key === '__none' ? 'Uncategorized' : c.name, icon: key === '__transfer' ? '🔁' : key === '__none' ? '🧾' : c.icon }
    }).sort((a, b) => b.ids.length - a.ids.length)
  }, [txs, data.categories]) // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const toggleGroup = (ids) => setSelected((s) => {
    const n = new Set(s)
    const all = ids.every((id) => n.has(id))
    ids.forEach((id) => (all ? n.delete(id) : n.add(id)))
    return n
  })
  const stopSelecting = () => { setSelecting(false); setSelected(new Set()) }
  useEffect(() => (selecting ? pushLayer(() => { setSelecting(false); setSelected(new Set()) }) : undefined), [selecting]) // phone Back leaves select mode
  const removeChosen = async () => {
    if (!chosen.length) return
    const parts = [chosenSum.expense > 0 && `expenses ${money(chosenSum.expense)}`, chosenSum.income > 0 && `income ${money(chosenSum.income)}`, chosen.some((t) => t.type === 'transfer') && `${chosen.filter((t) => t.type === 'transfer').length} transfer(s)`].filter(Boolean)
    const ok = await confirm({ title: `Delete ${chosen.length} record${chosen.length > 1 ? 's' : ''}?`, message: `${parts.join(' · ')}
This cannot be undone.`, confirmText: `Delete ${chosen.length}`, danger: true })
    if (!ok) return
    removeMany('transactions', chosen.map((t) => t.id))
    stopSelecting()
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Records</h1>
          <p>Your money, at a glance</p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          {selecting
            ? <button className="btn sm ghost" onClick={stopSelecting}>Cancel</button>
            : <>
                {txs.length > 0 && <button className="icon-btn" aria-label="Select records" title="Select records to delete" onClick={() => setSelecting(true)}><CheckSquare size={17} /></button>}
                <ExportButton initial={{ kinds: ['expense', 'income', 'transfer'], range }} />
              </>}
        </div>
      </div>

      <div className="stack">
        <div className="hero">
          <div className="label">Total · {periodLabel(mode, cursor)}</div>
          <div className="big num">{money(sum.total, { sign: sum.total !== 0 })}</div>
          <div className="pair">
            <div><span className="l"><ArrowUpRight size={14} /> Expense</span><b className="num">{money(sum.expense)}</b></div>
            <div><span className="l"><ArrowDownLeft size={14} /> Income</span><b className="num">{money(sum.income)}</b></div>
          </div>
        </div>

        <div className="row between wrap">
          <div className="seg" role="tablist">
            {MODES.map(([k, l]) => (
              <button key={k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{l}</button>
            ))}
          </div>
          <div className="stepper">
            <button className="icon-btn" aria-label="Previous" onClick={() => setCursor(shiftCursor(mode, cursor, -1))}><ChevronLeft size={18} /></button>
            <button className="lbl btn sm ghost" onClick={() => setCursor(new Date())} title="Jump to today">{periodLabel(mode, cursor)}</button>
            <button className="icon-btn" aria-label="Next" onClick={() => setCursor(shiftCursor(mode, cursor, 1))}><ChevronRight size={18} /></button>
          </div>
        </div>

        {selecting && (
          <div className="card pad selbar" role="region" aria-label="Selection">
            <div className="row between wrap">
              <div style={{ fontWeight: 800 }}>{chosen.length ? `${chosen.length} selected` : 'Tap records to select'}</div>
              <div className="row" style={{ gap: 8 }}>
                <button className="btn sm ghost" onClick={() => setSelected(allChosen ? new Set() : new Set(txs.map((t) => t.id)))}>{allChosen ? 'Clear' : 'Select all'}</button>
                <button className="btn sm danger-solid" disabled={!chosen.length} onClick={removeChosen}>Delete{chosen.length ? ` (${chosen.length})` : ''}</button>
              </div>
            </div>
            {groupsByCat.length > 1 && (
              <div className="chips" style={{ marginTop: 10 }} aria-label="Select by category">
                {groupsByCat.map((g) => {
                  const on = g.ids.every((id) => selected.has(id))
                  return <button key={g.key} type="button" aria-pressed={on} className={`chip ${on ? 'on' : ''}`} onClick={() => toggleGroup(g.ids)}>{g.icon} {g.name} · {g.ids.length}</button>
                })}
              </div>
            )}
          </div>
        )}

        {groups.length === 0 ? (
          <Empty emoji="🧾" title="No records yet" text="Tap the + button to add an income, expense or transfer."
            action={<button className="btn primary" onClick={() => setSheet({})}><Plus size={18} /> Add record</button>} />
        ) : (
          groups.map((g) => (
            <section className="day-group" key={g.date}>
              <div className="day-head">
                <span>{fmtDay(g.date)}</span>
                <span className="num">
                  {g.income > 0 && <span className="inc">{money(g.income, { sign: true })} </span>}
                  {g.expense > 0 && <span className="exp">{money(-g.expense)}</span>}
                </span>
              </div>
              <div className="card list">
                {g.items.map((t) => {
                  const c = cat(t.categoryId)
                  const isTr = t.type === 'transfer'
                  const title = isTr ? 'Transfer' : txCategoryIds(t).map((id) => cat(id)?.name).filter(Boolean).join(' + ') || 'Uncategorized'
                  const sub = isTr
                    ? `${acc(t.accountId)?.name || '—'} → ${acc(t.toAccountId)?.name || '—'}`
                    : acc(t.accountId)?.name || 'Deleted account'
                  return (
                    <button className="item" key={t.id} aria-pressed={selecting ? selected.has(t.id) : undefined} onClick={() => (selecting ? toggle(t.id) : setSheet(t))}>
                      {selecting && <span className={`chk ${selected.has(t.id) ? 'on' : ''}`} aria-hidden="true">{selected.has(t.id) && <Check size={14} />}</span>}
                      <span className="ico" style={{ background: `${isTr ? '#5b7cff' : c?.color || '#64748b'}22` }}>
                        {isTr ? '🔁' : c?.icon || '🧾'}
                      </span>
                      <span className="main">
                        <div className="t">{title}</div>
                        <div className="s">{[sub, t.note, fmtTime(t.time)].filter(Boolean).join(' · ')}</div>
                      </span>
                      <span className={`amt ${t.type === 'income' ? 'inc' : t.type === 'expense' ? 'exp' : 'tr-col'}`}>
                        {t.type === 'income' ? '+' : t.type === 'expense' ? '−' : ''}{money(t.amount)}
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>
          ))
        )}
      </div>

      {!selecting && <button className="fab" aria-label="Add record" onClick={() => setSheet({})}><Plus /></button>}
      {sheet && <AddSheet initial={sheet.id ? sheet : null} defaultDate={mode === 'day' ? toDateStr(cursor) : undefined} onClose={() => setSheet(null)} />}
    </div>
  )
}
