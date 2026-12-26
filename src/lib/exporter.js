// Export: turns the user's data + their choices into plain tables ("sections").
// Pure functions (no DOM): xlsx.js writes them as an Excel workbook, exportPdf.js as a PDF.
//
// selection = {
//   kinds:       ['expense','income','transfer','categories','accounts','budgets','emis','loans','reminders'],
//   range:       null (all time) | { from:'YYYY-MM-DD', to:'YYYY-MM-DD' },
//   categoryIds: null (all categories) | string[]   — may include '__none' for "Uncategorized"
//   accountId:   (optional) only records that touch this account (as source or destination)
// }
//
// section = { id, title, subtitle, columns:[{ key, label, type }], rows:[[…]], totals:[…]|null }
// column types: 'text' | 'date' | 'money' | 'int' | 'percent' (percent values are fractions, 0.25 = 25 %)
import { accountBalance, inRange, periodRange } from './calc'
import { emiStats } from './emi'
import { interestSummary, loanLabel, loanStats } from './loans'
import { REPEATS, nextOccurrence } from './reminders'
import { round2, toDateStr } from './util'

export const NONE_ID = '__none'

export const KINDS = [
  { id: 'expense', label: 'Expenses', icon: '💸', needsRange: true, needsCategories: true },
  { id: 'income', label: 'Income', icon: '💰', needsRange: true, needsCategories: true },
  { id: 'transfer', label: 'Transfers', icon: '🔁', needsRange: true },
  { id: 'categories', label: 'Categories', icon: '🗂️', needsRange: true, needsCategories: true },
  { id: 'accounts', label: 'Accounts', icon: '🏦', needsRange: true },
  { id: 'budgets', label: 'Budgets', icon: '🎯' },
  { id: 'emis', label: 'EMIs', icon: '🏷️' },
  { id: 'loans', label: 'Loans & people', icon: '🤝' },
  { id: 'reminders', label: 'Reminders', icon: '⏰' },
]

/** Which things can be exported for this user (no-account users only have the simple pages). */
export function availableKinds(data, isLocal) {
  const s = data.settings || {}
  const ids = ['expense', 'income', 'transfer', 'categories', 'accounts']
  if (!isLocal) {
    ids.push('budgets')
    if (s.showEmi || data.emis?.length) ids.push('emis')
    if (s.showLoans || data.loans?.length) ids.push('loans')
    if (s.showReminders || data.reminders?.length) ids.push('reminders')
  }
  return KINDS.filter((k) => ids.includes(k.id))
}

const fmtShort = (s) => new Date(s + 'T00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

export function rangeLabel(range) {
  if (!range) return 'All time'
  return range.from === range.to ? fmtShort(range.from) : `${fmtShort(range.from)} – ${fmtShort(range.to)}`
}

/** Named periods for the picker. */
export function presetRange(key, now = new Date()) {
  if (key === 'month') return periodRange('month', now)
  if (key === 'last') return periodRange('month', new Date(now.getFullYear(), now.getMonth() - 1, 1))
  if (key === 'year') return { from: `${now.getFullYear()}-01-01`, to: `${now.getFullYear()}-12-31` }
  return null // 'all'
}

const sortNewest = (a, b) => (a.date === b.date ? (b.time || '').localeCompare(a.time || '') : a.date < b.date ? 1 : -1)

// a record whose category was deleted counts as "Uncategorized"
const catIdOf = (t, categories) => (categories.some((c) => c.id === t.categoryId) ? t.categoryId : NONE_ID)
const inAccount = (t, sel) => !sel.accountId || t.accountId === sel.accountId || t.toAccountId === sel.accountId
const accountNote = (data, sel) => (sel.accountId ? ` · Account: ${data.accounts.find((a) => a.id === sel.accountId)?.name || '—'}` : '')
const keepCategory = (t, ids, categories) => !ids || ids.includes(catIdOf(t, categories)) || (t.extraCategoryIds || []).some((x) => ids.includes(x))

function categoryFilterText(ids, categories) {
  if (!ids) return 'All categories'
  const names = ids.map((id) => (id === NONE_ID ? 'Uncategorized' : categories.find((c) => c.id === id)?.name)).filter(Boolean)
  return names.length > 4 ? `${names.slice(0, 4).join(', ')} +${names.length - 4} more` : names.join(', ')
}

function recordsSection(kind, data, sel) {
  const accName = (id) => data.accounts.find((a) => a.id === id)?.name || '—'
  const catName = (id) => data.categories.find((c) => c.id === id)?.name || 'Uncategorized'
  const txs = data.transactions
    .filter((t) => t.type === kind && inAccount(t, sel) && (!sel.range || inRange(t, sel.range)) && (kind === 'transfer' || keepCategory(t, sel.categoryIds, data.categories)))
    .sort(sortNewest)
  const isTr = kind === 'transfer'
  const columns = [
    { key: 'date', label: 'Date', type: 'date' },
    { key: 'time', label: 'Time', type: 'text' },
    isTr ? { key: 'from', label: 'From account', type: 'text' } : { key: 'category', label: 'Category', type: 'text' },
    isTr ? { key: 'to', label: 'To account', type: 'text' } : { key: 'account', label: 'Account', type: 'text' },
    { key: 'note', label: 'Note', type: 'text' },
    { key: 'amount', label: 'Amount', type: 'money' },
  ]
  const rows = txs.map((t) => [t.date, t.time || '', isTr ? accName(t.accountId) : [t.categoryId, ...(t.extraCategoryIds || [])].map(catName).join(', '), isTr ? accName(t.toAccountId) : accName(t.accountId), t.note || '', t.amount])
  const total = round2(txs.reduce((s, t) => s + t.amount, 0))
  const title = { expense: 'Expenses', income: 'Income', transfer: 'Transfers' }[kind]
  return {
    id: kind, title,
    subtitle: `${rangeLabel(sel.range)}${isTr ? '' : ` · ${categoryFilterText(sel.categoryIds, data.categories)}`}${accountNote(data, sel)}`,
    columns, rows, totals: rows.length ? [`Total (${rows.length})`, '', '', '', '', total] : null, total,
  }
}

function categoriesSection(data, sel) {
  const txs = data.transactions.filter((t) => (t.type === 'expense' || t.type === 'income') && inAccount(t, sel) && (!sel.range || inRange(t, sel.range)))
  const rows = []
  const sums = { expense: 0, income: 0 }
  const make = (id, name, type) => {
    const mine = txs.filter((t) => t.type === type && (id === NONE_ID ? !data.categories.some((c) => c.id === t.categoryId) : t.categoryId === id))
    const total = round2(mine.reduce((s, t) => s + t.amount, 0))
    return { id, name, type, count: mine.length, total }
  }
  const list = data.categories.filter((c) => !sel.categoryIds || sel.categoryIds.includes(c.id)).map((c) => make(c.id, c.name, c.type))
  for (const type of ['expense', 'income']) {
    const orphan = make(NONE_ID, 'Uncategorized', type)
    if (orphan.count && (!sel.categoryIds || sel.categoryIds.includes(NONE_ID))) list.push(orphan)
  }
  const out = list.sort((a, b) => (a.type === b.type ? b.total - a.total || a.name.localeCompare(b.name) : a.type === 'expense' ? -1 : 1))
  for (const c of out) {
    sums[c.type] += c.total
    rows.push([c.name, c.type === 'expense' ? 'Expense' : 'Income', c.count, c.total])
  }
  return {
    id: 'categories', title: 'Categories',
    subtitle: `${rangeLabel(sel.range)} · totals per category${accountNote(data, sel)}`,
    columns: [{ key: 'name', label: 'Category', type: 'text' }, { key: 'type', label: 'Type', type: 'text' }, { key: 'count', label: 'Records', type: 'int' }, { key: 'total', label: 'Total', type: 'money' }],
    rows, totals: null, extra: { expense: round2(sums.expense), income: round2(sums.income) },
  }
}

function accountsSection(data, sel) {
  const rows = data.accounts.filter((a) => !sel.accountId || a.id === sel.accountId).map((a) => {
    const txs = data.transactions.filter((t) => !sel.range || inRange(t, sel.range))
    let inn = 0
    let out = 0
    for (const t of txs) {
      if (t.type === 'income' && t.accountId === a.id) inn += t.amount
      else if (t.type === 'expense' && t.accountId === a.id) out += t.amount
      else if (t.type === 'transfer') {
        if (t.toAccountId === a.id) inn += t.amount
        if (t.accountId === a.id) out += t.amount
      }
    }
    return [a.name, a.type, Number(a.balance) || 0, accountBalance(a, data.transactions), round2(inn), round2(out)]
  })
  const sum = (i) => round2(rows.reduce((s, r) => s + r[i], 0))
  return {
    id: 'accounts', title: 'Accounts',
    subtitle: `Balances now · money in / out for ${rangeLabel(sel.range).toLowerCase() === 'all time' ? 'all time' : rangeLabel(sel.range)}`,
    columns: [{ key: 'name', label: 'Account', type: 'text' }, { key: 'type', label: 'Type', type: 'text' }, { key: 'open', label: 'Opening balance', type: 'money' }, { key: 'bal', label: 'Current balance', type: 'money' }, { key: 'in', label: 'Money in', type: 'money' }, { key: 'out', label: 'Money out', type: 'money' }],
    rows, totals: rows.length ? ['Total', '', sum(2), sum(3), sum(4), sum(5)] : null,
  }
}

function budgetsSection(data, now) {
  const month = periodRange('month', now)
  const rows = data.budgets
    .map((b) => {
      const c = data.categories.find((x) => x.id === b.categoryId)
      if (!c) return null
      const spent = round2(data.transactions.filter((t) => t.type === 'expense' && t.categoryId === c.id && inRange(t, month)).reduce((s, t) => s + t.amount, 0))
      return [c.name, b.amount, spent, round2(b.amount - spent), b.amount ? spent / b.amount : 0]
    })
    .filter(Boolean)
    .sort((a, b) => b[4] - a[4])
  const tb = round2(rows.reduce((s, r) => s + r[1], 0))
  const ts = round2(rows.reduce((s, r) => s + r[2], 0))
  return {
    id: 'budgets', title: 'Budgets',
    subtitle: `Monthly limits · spending in ${now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}`,
    columns: [{ key: 'cat', label: 'Category', type: 'text' }, { key: 'budget', label: 'Monthly budget', type: 'money' }, { key: 'spent', label: 'Spent', type: 'money' }, { key: 'left', label: 'Remaining', type: 'money' }, { key: 'used', label: 'Used', type: 'percent' }],
    rows, totals: rows.length ? ['Total', tb, ts, round2(tb - ts), tb ? ts / tb : 0] : null,
  }
}

function emisSection(data) {
  const rows = data.emis.map((e) => {
    const s = emiStats(e)
    return [e.name, e.lender || '', e.totalAmount, e.emiAmount, e.totalMonths, s.paidCount, s.pending, s.paidAmount, s.remaining, s.done ? '' : s.nextDue, s.done ? 'Completed' : s.overdue ? 'Overdue' : 'Ongoing']
  })
  const sum = (i) => round2(rows.reduce((s, r) => s + r[i], 0))
  return {
    id: 'emis', title: 'EMIs', subtitle: 'Instalment loans',
    columns: [
      { key: 'name', label: 'EMI', type: 'text' }, { key: 'lender', label: 'Lender', type: 'text' }, { key: 'total', label: 'Total amount', type: 'money' }, { key: 'emi', label: 'Monthly EMI', type: 'money' },
      { key: 'months', label: 'Months', type: 'int' }, { key: 'paid', label: 'Paid months', type: 'int' }, { key: 'pending', label: 'Pending months', type: 'int' },
      { key: 'paidAmt', label: 'Paid amount', type: 'money' }, { key: 'remaining', label: 'Remaining', type: 'money' }, { key: 'next', label: 'Next due', type: 'date' }, { key: 'status', label: 'Status', type: 'text' },
    ],
    rows, totals: rows.length ? ['Total', '', sum(2), sum(3), '', '', '', sum(7), sum(8), '', ''] : null,
  }
}

function loansSection(data, now) {
  const today = toDateStr(now)
  const rows = data.loans.map((l) => {
    const s = loanStats(l, today)
    const person = data.people.find((p) => p.id === l.personId)?.name || '—'
    return [person, l.direction === 'lent' ? 'I gave' : 'I took', loanLabel(l), l.startDate, s.principalIn, s.principalPaid, s.principalBalance, interestSummary(l), s.interestAccrued, s.interestPaid, Math.max(0, s.interestDue), s.settled ? 'Settled' : 'Active', s.outstanding]
  })
  const sum = (i) => round2(rows.reduce((t, r) => t + r[i], 0))
  return {
    id: 'loans', title: 'Loans & people', subtitle: `Money lent and borrowed · as of ${fmtShort(today)}`,
    columns: [
      { key: 'person', label: 'Person', type: 'text' }, { key: 'dir', label: 'Direction', type: 'text' }, { key: 'title', label: 'Loan', type: 'text' }, { key: 'start', label: 'Start', type: 'date' },
      { key: 'amount', label: 'Amount', type: 'money' }, { key: 'pPaid', label: 'Principal paid', type: 'money' }, { key: 'pBal', label: 'Principal balance', type: 'money' }, { key: 'interest', label: 'Interest terms', type: 'text' },
      { key: 'iCharged', label: 'Interest charged', type: 'money' }, { key: 'iPaid', label: 'Interest paid', type: 'money' }, { key: 'iDue', label: 'Interest due', type: 'money' }, { key: 'status', label: 'Status', type: 'text' }, { key: 'settle', label: 'To settle', type: 'money' },
    ],
    rows, totals: null, extra: { count: rows.length, toSettle: sum(12) },
  }
}

function remindersSection(data) {
  const rows = data.reminders.map((r) => {
    const next = nextOccurrence(r)
    return [r.title, r.amount || 0, next ? `${toDateStr(next)} ${String(next.getHours()).padStart(2, '0')}:${String(next.getMinutes()).padStart(2, '0')}` : '', REPEATS.find((x) => x.id === r.repeat)?.label || 'Once', r.until || '', next ? 'Upcoming' : 'Completed']
  })
  return {
    id: 'reminders', title: 'Reminders', subtitle: 'Bill reminders',
    columns: [{ key: 'title', label: 'Reminder', type: 'text' }, { key: 'amount', label: 'Amount', type: 'money' }, { key: 'next', label: 'Next due', type: 'text' }, { key: 'repeat', label: 'Repeats', type: 'text' }, { key: 'until', label: 'Until', type: 'date' }, { key: 'status', label: 'Status', type: 'text' }],
    rows, totals: null,
  }
}

/**
 * Builds every section the user ticked, in a fixed order.
 * Returns { sections, meta } where meta carries the headline numbers for the PDF cover.
 */
export function buildReport(data, sel, now = new Date()) {
  const order = KINDS.map((k) => k.id).filter((id) => sel.kinds.includes(id))
  const sections = order.map((id) => {
    if (id === 'expense' || id === 'income' || id === 'transfer') return recordsSection(id, data, sel)
    if (id === 'categories') return categoriesSection(data, sel)
    if (id === 'accounts') return accountsSection(data, sel)
    if (id === 'budgets') return budgetsSection(data, now)
    if (id === 'emis') return emisSection(data)
    if (id === 'loans') return loansSection(data, now)
    return remindersSection(data)
  })
  const exp = sections.find((s) => s.id === 'expense')
  const inc = sections.find((s) => s.id === 'income')
  return {
    sections,
    rowCount: sections.reduce((n, s) => n + s.rows.length, 0),
    meta: {
      range: sel.range,
      rangeText: rangeLabel(sel.range),
      generatedAt: toDateStr(now),
      summary: exp || inc ? { expense: exp?.total ?? null, income: inc?.total ?? null, net: exp && inc ? round2(inc.total - exp.total) : null } : null,
    },
  }
}

/** Short file-name stem, e.g. "Expenses-2026-12", "Report-2026-12-05". */
export function reportFileStem(sel, now = new Date(), extra = '') {
  const names = KINDS.filter((k) => sel.kinds.includes(k.id)).map((k) => k.label.replace(/[^A-Za-z]+/g, ''))
  const what = names.length === 1 ? names[0] : names.length === 2 && sel.kinds.includes('expense') && sel.kinds.includes('income') ? 'Expenses-Income' : 'Report'
  return `PocketZen-${what}${extra ? `-${extra}` : ''}-${toDateStr(now)}`
}
