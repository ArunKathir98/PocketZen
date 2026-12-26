import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, FileDown } from 'lucide-react'
import { useApp } from '../lib/store'
import { txCategoryIds, accountBalance, accountEntries, groupEntriesByDay, inRange, periodLabel, periodRange, shiftCursor, summarizeEntries } from '../lib/calc'
import { ACCOUNT_TYPES } from '../lib/defaults'
import { fmtDay, fmtTime, money, round2 } from '../lib/util'
import AddSheet from './AddSheet'
import ExportModal from './ExportModal'
import { Modal } from './ui'

const MODES = [['month', 'Monthly'], ['week', 'Weekly'], ['day', 'Daily'], ['all', 'All']]
const FILTERS = [['all', 'All'], ['expense', 'Expenses'], ['income', 'Income'], ['transfer', 'Transfers']]

/** Everything that went in or out of one account: expenses, income and transfers, with a period filter. */
export default function AccountDetail({ account, onClose }) {
  const { data } = useApp()
  const [mode, setMode] = useState('month')
  const [cursor, setCursor] = useState(() => new Date())
  const [filter, setFilter] = useState('all')
  const [edit, setEdit] = useState(null)
  const [exporting, setExporting] = useState(false)

  const range = useMemo(() => (mode === 'all' ? null : periodRange(mode, cursor)), [mode, cursor])
  const all = useMemo(() => accountEntries(data.transactions, account.id), [data.transactions, account.id])
  const inPeriod = useMemo(() => all.filter((e) => !range || inRange(e.t, range)), [all, range])
  const shown = useMemo(() => inPeriod.filter((e) => filter === 'all' || e.t.type === filter), [inPeriod, filter])
  const sum = useMemo(() => summarizeEntries(inPeriod), [inPeriod])
  const groups = useMemo(() => groupEntriesByDay(shown), [shown])
  const balance = accountBalance(account, data.transactions)
  const type = ACCOUNT_TYPES.find((t) => t.id === account.type) || ACCOUNT_TYPES[5]
  const cat = (id) => data.categories.find((c) => c.id === id)
  const accName = (id) => data.accounts.find((a) => a.id === id)?.name || 'Deleted account'
  const count = (t) => inPeriod.filter((e) => e.t.type === t).length

  const describe = (e) => {
    const { t } = e
    if (t.type === 'transfer') return e.delta < 0 ? { icon: '🔁', title: `Transfer to ${accName(t.toAccountId)}` } : { icon: '🔁', title: `Transfer from ${accName(t.accountId)}` }
    const c = cat(t.categoryId)
    return { icon: c?.icon || '🧾', title: txCategoryIds(t).map((id) => cat(id)?.name).filter(Boolean).join(' + ') || 'Uncategorized' }
  }

  return (
    <Modal title={`${type.emoji} ${account.name}`} onClose={onClose}>
      <div className="stack">
        <div className="card pad" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
          <div className="muted" style={{ fontSize: 11, fontWeight: 700 }}>CURRENT BALANCE</div>
          <div className={`num ${balance < 0 ? 'exp' : ''}`} style={{ fontSize: 26, fontWeight: 800, letterSpacing: '-0.03em' }}>{money(balance)}</div>
          <div className="muted" style={{ fontSize: 12 }}>{type.label}{account.note ? ` · ${account.note}` : ''} · opening {money(Number(account.balance) || 0)}</div>
        </div>

        <div className="seg full">
          {MODES.map(([k, l]) => <button key={k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{l}</button>)}
        </div>
        {mode !== 'all' && (
          <div className="stepper" style={{ justifyContent: 'space-between' }}>
            <button className="icon-btn" aria-label="Previous period" onClick={() => setCursor(shiftCursor(mode, cursor, -1))}><ChevronLeft size={18} /></button>
            <button className="lbl btn sm ghost" onClick={() => setCursor(new Date())}>{periodLabel(mode, cursor)}</button>
            <button className="icon-btn" aria-label="Next period" onClick={() => setCursor(shiftCursor(mode, cursor, 1))}><ChevronRight size={18} /></button>
          </div>
        )}

        <div className="grid-3" style={{ gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
          {[['Money in', sum.moneyIn, 'inc'], ['Money out', sum.moneyOut, 'exp'], ['Net', sum.net, sum.net < 0 ? 'exp' : 'inc']].map(([l, v, tone]) => (
            <div key={l} style={{ background: 'var(--surface-2)', borderRadius: 14, padding: '8px 10px' }}>
              <div className="muted" style={{ fontSize: 10.5, fontWeight: 700 }}>{l}</div>
              <div className={`num ${tone}`} style={{ fontWeight: 800, fontSize: 13.5 }}>{l === 'Net' && v > 0 ? '+' : ''}{money(v)}</div>
            </div>
          ))}
        </div>

        <div className="chips">
          {FILTERS.map(([k, l]) => (
            <button key={k} type="button" aria-pressed={filter === k} className={`chip ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>
              {l}{k === 'all' ? ` (${inPeriod.length})` : ` (${count(k)})`}
            </button>
          ))}
        </div>

        {groups.length === 0 ? (
          <p className="muted" style={{ textAlign: 'center', padding: '18px 0' }}>
            Nothing {filter === 'all' ? 'recorded' : `in ${FILTERS.find((f) => f[0] === filter)[1].toLowerCase()}`} for this account{mode === 'all' ? ' yet' : ' in this period'}.
          </p>
        ) : (
          groups.map((g) => (
            <section key={g.date}>
              <div className="day-head">
                <span>{fmtDay(g.date)}</span>
                <span className="num">
                  {g.moneyIn > 0 && <span className="inc">{money(g.moneyIn, { sign: true })} </span>}
                  {g.moneyOut > 0 && <span className="exp">{money(-g.moneyOut)}</span>}
                </span>
              </div>
              <div className="card list">
                {g.items.map((e) => {
                  const d = describe(e)
                  const tone = e.t.type === 'transfer' ? 'tr-col' : e.delta > 0 ? 'inc' : 'exp'
                  return (
                    <button className="item" key={`${e.t.id}${e.delta > 0 ? '+' : '-'}`} onClick={() => setEdit(e.t)}>
                      <span className="ico" style={{ background: `${cat(e.t.categoryId)?.color || '#64748b'}22` }}>{d.icon}</span>
                      <span className="main">
                        <div className="t">{d.title}</div>
                        <div className="s">{[e.t.note, fmtTime(e.t.time)].filter(Boolean).join(' · ')}</div>
                      </span>
                      <span className={`amt ${tone}`}>{e.delta > 0 ? '+' : '−'}{money(round2(Math.abs(e.delta)))}</span>
                    </button>
                  )
                })}
              </div>
            </section>
          ))
        )}

        <button className="btn ghost" onClick={() => setExporting(true)}><FileDown size={16} /> Export this account</button>
      </div>
      {edit && <AddSheet initial={edit} onClose={() => setEdit(null)} />}
      {exporting && <ExportModal initial={{ kinds: ['expense', 'income', 'transfer'], range, accountId: account.id }} onClose={() => setExporting(false)} />}
    </Modal>
  )
}
