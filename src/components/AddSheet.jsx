import { useMemo, useState } from 'react'
import { ArrowRightLeft, Trash2, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { monthSpentByCategory } from '../lib/calc'
import { currencySymbol, money, nowTimeStr, round2, todayStr } from '../lib/util'
import { Modal } from './ui'
import { useDialog } from './dialog'

const moneyInput = (set) => (e) => /^\d*\.?\d{0,2}$/.test(e.target.value) && set(e.target.value)

export default function AddSheet({ initial, defaultDate, onClose }) {
  const { data, add, addMany, update, remove } = useApp()
  const { confirm } = useDialog()
  const editing = !!initial?.id
  const [type, setType] = useState(initial?.type || 'expense')
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '')
  const [accountId, setAccountId] = useState(initial?.accountId || data.accounts[0]?.id || '')
  const [toAccountId, setToAccountId] = useState(
    initial?.toAccountId || data.accounts.find((a) => a.id !== (initial?.accountId || data.accounts[0]?.id))?.id || '',
  )
  const [categoryId, setCategoryId] = useState(initial?.categoryId || '')
  const [multi, setMulti] = useState(false) // several categories at once, each with its own amount (new records only)
  const [picked, setPicked] = useState([]) // category ids, in the order they were chosen
  const [amounts, setAmounts] = useState({}) // category id → amount text
  const [note, setNote] = useState(initial?.note || '')
  const [date, setDate] = useState(initial?.date || defaultDate || todayStr())
  const [time, setTime] = useState(initial?.time || nowTimeStr())
  const [err, setErr] = useState('')

  const cats = useMemo(() => data.categories.filter((c) => c.type === type), [data.categories, type])
  const value = parseFloat(amount) || 0
  const canMulti = !editing && type !== 'transfer' && cats.length > 1

  const budget = !multi && type === 'expense' && categoryId ? data.budgets.find((b) => b.categoryId === categoryId) : null
  const spent = budget ? monthSpentByCategory(data.transactions, categoryId, date, initial?.id) : 0
  const remaining = budget ? round2(budget.amount - spent) : 0
  const after = round2(remaining - value)
  const multiTotal = round2(picked.reduce((s, id) => s + (parseFloat(amounts[id]) || 0), 0))

  const switchType = (t) => {
    setType(t)
    setCategoryId('')
    setPicked([])
    setAmounts({})
    setMulti(false)
    setErr('')
  }

  const toggleMulti = () => {
    if (!multi) {
      // carry over what was already chosen / typed
      if (categoryId) {
        setPicked([categoryId])
        if (amount) setAmounts({ [categoryId]: amount })
      }
    } else if (picked.length) {
      setCategoryId(picked[0])
      if (picked.length === 1 && amounts[picked[0]]) setAmount(amounts[picked[0]])
    }
    setMulti(!multi)
    setErr('')
  }

  const pickCategory = (id) => {
    if (!multi) return setCategoryId(id)
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  }

  const save = () => {
    if (!accountId) return setErr('Choose an account (add one in Accounts first).')
    if (multi && type !== 'transfer') {
      if (!picked.length) return setErr('Choose at least one category.')
      const bad = picked.find((id) => !((parseFloat(amounts[id]) || 0) > 0))
      if (bad) return setErr(`Enter an amount for ${data.categories.find((c) => c.id === bad)?.name || 'each category'}.`)
      addMany('transactions', picked.map((id) => ({
        type, amount: round2(parseFloat(amounts[id])), accountId, toAccountId: null, categoryId: id, note: note.trim(), date, time,
      })))
      return onClose()
    }
    if (!(value > 0)) return setErr('Enter an amount greater than zero.')
    if (type === 'transfer') {
      if (!toAccountId) return setErr('Choose the account to transfer to.')
      if (toAccountId === accountId) return setErr('Pick two different accounts.')
    } else if (!categoryId) return setErr('Choose a category.')
    const tx = {
      type,
      amount: round2(value),
      accountId,
      toAccountId: type === 'transfer' ? toAccountId : null,
      categoryId: type === 'transfer' ? null : categoryId,
      note: note.trim(),
      date,
      time,
    }
    if (editing) update('transactions', initial.id, tx)
    else add('transactions', tx)
    onClose()
  }

  const del = async () => {
    if (await confirm({ title: 'Delete this record?', message: 'This cannot be undone.', confirmText: 'Delete', danger: true })) {
      remove('transactions', initial.id)
      onClose()
    }
  }

  const accountSelect = (label, val, set, exclude) => (
    <div className="field">
      <label>{label}</label>
      <div className="chips">
        {data.accounts.filter((a) => a.id !== exclude).map((a) => (
          <button type="button" key={a.id} className={`chip ${val === a.id ? 'on' : ''}`} onClick={() => set(a.id)}>
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: a.color }} />
            {a.name}
          </button>
        ))}
      </div>
    </div>
  )

  const showMulti = multi && type !== 'transfer'

  return (
    <Modal
      title={editing ? 'Edit record' : 'Add record'}
      onClose={onClose}
      footer={
        <div className="stack" style={{ gap: 10 }}>
          {err && <p className="err" role="alert" style={{ margin: 0 }}>{err}</p>}
          <div className="row">
            {editing && <button className="btn danger" onClick={del} aria-label="Delete"><Trash2 size={18} /></button>}
            <button className="btn primary block" onClick={save}>
              {editing ? 'Save changes' : showMulti && picked.length > 1 ? `Save ${picked.length} records` : 'Save'}
            </button>
          </div>
        </div>
      }
    >
      <div className="stack">
        <div className="seg full" role="tablist">
          <button className={type === 'income' ? 'on' : ''} onClick={() => switchType('income')}>Income</button>
          <button className={`exp-on ${type === 'expense' ? 'on' : ''}`} onClick={() => switchType('expense')}>Expense</button>
          <button className={`tr-on ${type === 'transfer' ? 'on' : ''}`} onClick={() => switchType('transfer')}>Transfer</button>
        </div>

        {!showMulti && (
          <div className="amount-wrap">
            <span className="cur">{currencySymbol()}</span>
            <input inputMode="decimal" placeholder="0" autoFocus aria-label="Amount" value={amount} style={{ width: `${Math.max(2, amount.length + 1)}ch` }}
              onChange={moneyInput(setAmount)} />
          </div>
        )}

        {budget && (
          <div className={`note-box ${after < 0 ? 'bad' : after < budget.amount * 0.2 ? 'warn' : ''}`}>
            <span>
              Budget left for this category: <b className="num">{money(remaining)}</b> of {money(budget.amount)}
              {value > 0 && <> · after this: <b className="num">{money(after)}</b></>}
            </span>
          </div>
        )}

        {type === 'transfer' ? (
          <>
            {accountSelect('From account', accountId, (id) => { setAccountId(id); if (id === toAccountId) setToAccountId('') })}
            <div className="row" style={{ justifyContent: 'center', color: 'var(--muted)' }}><ArrowRightLeft size={18} /></div>
            {accountSelect('To account', toAccountId, setToAccountId, accountId)}
          </>
        ) : (
          <>
            {accountSelect('Account', accountId, setAccountId)}
            <div className="field">
              <div className="row between">
                <label>{showMulti ? `Categories${picked.length ? ` (${picked.length} selected)` : ''}` : 'Category'}</label>
                {canMulti && (
                  <button type="button" className={`chip ${multi ? 'on' : ''}`} style={{ padding: '4px 10px' }} aria-pressed={multi} onClick={toggleMulti}>
                    {multi ? '✓ ' : ''}Multiple
                  </button>
                )}
              </div>
              {cats.length ? (
                <div className="cat-grid">
                  {cats.map((c) => {
                    const on = multi ? picked.includes(c.id) : categoryId === c.id
                    return (
                      <button type="button" key={c.id} aria-pressed={on} className={`cat-tile ${on ? 'on' : ''}`} onClick={() => pickCategory(c.id)}>
                        <span className="e">{c.icon}</span>{c.name}
                      </button>
                    )
                  })}
                </div>
              ) : <p className="muted">No {type} categories yet — add some in Categories.</p>}
            </div>

            {showMulti && (
              <div className="field">
                <label>Amount for each category</label>
                {picked.length === 0 ? (
                  <p className="muted" style={{ fontSize: 12.5 }}>Tap the categories above, then enter an amount for each. One record is saved per category.</p>
                ) : (
                  <div className="card list" style={{ boxShadow: 'none' }}>
                    {picked.map((id, i) => {
                      const c = data.categories.find((x) => x.id === id)
                      return (
                        <div className="item" key={id} style={{ padding: '6px 8px' }}>
                          <span className="ico" style={{ width: 32, height: 32, fontSize: 16, borderRadius: 10, background: `${c?.color || '#64748b'}22` }}>{c?.icon}</span>
                          <span className="main"><div className="t">{c?.name}</div></span>
                          <input className="input num" style={{ width: 110, textAlign: 'right', padding: '8px 10px' }} inputMode="decimal" placeholder="0" aria-label={`Amount for ${c?.name}`}
                            autoFocus={i === picked.length - 1 && !amounts[id]} value={amounts[id] || ''} onChange={moneyInput((v) => setAmounts((a) => ({ ...a, [id]: v })))} />
                          <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} aria-label={`Remove ${c?.name}`} onClick={() => pickCategory(id)}><X size={14} /></button>
                        </div>
                      )
                    })}
                  </div>
                )}
                {picked.length > 0 && <div className="row between" style={{ fontSize: 13, fontWeight: 700 }}><span className="muted">Total</span><span className="num">{money(multiTotal)}</span></div>}
              </div>
            )}
          </>
        )}

        <div className="dt-row">
          <div className="field"><label htmlFor="d">Date</label><input id="d" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div className="field"><label htmlFor="t">Time</label><input id="t" type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} /></div>
        </div>
        <div className="field">
          <label htmlFor="n">Note</label>
          <textarea id="n" className="textarea" rows={2} placeholder="Add a note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
    </Modal>
  )
}
