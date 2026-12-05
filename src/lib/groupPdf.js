// Builds a shareable PDF of a group's summary entirely in the browser.
// Drawing and PDF packing live in pdfKit.js.
import { Doc, GREEN, M, MUTED, RED, W, finishPdf, loadImage, logoUrl } from './pdfKit'
import { computeBalances, formatGroupId, groupMoney, groupTotal, live, memberName, suggestSettlements } from './groupState'

const dmy = (s) => new Date(s + 'T00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/** The summary PDF: totals, balances, suggested payments, payments made and every expense. */
export async function buildGroupPdf(group) {
  const money = groupMoney(group.currency)
  const doc = new Doc()
  const logo = await loadImage(logoUrl)
  const ctx = doc.ctx

  // header band
  const g = ctx.createLinearGradient(0, 0, W, 130)
  g.addColorStop(0, '#8fe69a')
  g.addColorStop(0.55, '#1ccbb0')
  g.addColorStop(1, '#03a7c3')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, 130)
  if (logo) ctx.drawImage(logo, M, 26, 56 * (logo.width / logo.height), 56)
  doc.text('PocketZen', M + 56 * ((logo?.width || 1) / (logo?.height || 1)) + 14, 52, { size: 24, weight: '800', color: '#04323d' })
  doc.text('Group summary', M + 56 * ((logo?.width || 1) / (logo?.height || 1)) + 14, 74, { size: 13, weight: '600', color: '#04323d' })
  doc.text(group.name, M, 112, { size: 22, weight: '800', color: '#04323d' })
  doc.text(`Group ID ${formatGroupId(group.id)}`, W - M, 52, { size: 11, weight: '700', color: '#04323d', align: 'right' })
  doc.text(`Generated ${dmy(new Date().toISOString().slice(0, 10))}`, W - M, 72, { size: 11, color: '#04323d', align: 'right' })
  doc.text(`Currency ${group.currency}`, W - M, 92, { size: 11, color: '#04323d', align: 'right' })
  doc.y = 156

  const balances = computeBalances(group).sort((a, b) => a.name.localeCompare(b.name))
  const expenses = live(group, 'expenses').sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.u - a.u))
  const payments = live(group, 'payments').sort((a, b) => (a.date < b.date ? 1 : -1))
  const plan = suggestSettlements(balances)

  // totals
  const stats = [
    ['Total spent', money(groupTotal(group))],
    ['Expenses', String(expenses.length)],
    ['People', String(balances.length)],
    ['Payments recorded', String(payments.length)],
  ]
  const bw = (W - 2 * M - 3 * 12) / 4
  stats.forEach(([k, v], i) => {
    const x = M + i * (bw + 12)
    ctx.fillStyle = '#eef8f6'
    ctx.beginPath()
    ctx.roundRect(x, doc.y, bw, 58, 12)
    ctx.fill()
    doc.text(k, x + 12, doc.y + 22, { size: 10.5, weight: '700', color: MUTED })
    doc.text(v, x + 12, doc.y + 45, { size: 16, weight: '800' })
  })
  doc.y += 70

  doc.heading('Balances')
  doc.table(
    [{ w: 3 }, { w: 2, align: 'right' }, { w: 2, align: 'right' }, { w: 2.4, align: 'right' }],
    ['Person', 'Paid', 'Share', 'Balance'],
    balances.map((b) => [
      { t: b.name, weight: '600' },
      money(b.paid),
      money(b.share),
      { t: b.net === 0 ? 'Settled' : b.net > 0 ? `Gets ${money(b.net)}` : `Owes ${money(-b.net)}`, color: b.net > 0 ? GREEN : b.net < 0 ? RED : MUTED, weight: '700' },
    ]),
  )

  doc.heading('Suggested payments to settle up')
  if (!plan.length) doc.table([{ w: 1 }], ['Status'], [[{ t: 'Everyone is settled up. Nothing to pay.', color: GREEN, weight: '700' }]])
  else
    doc.table(
      [{ w: 1 }, { w: 3.4 }, { w: 2, align: 'right' }],
      ['#', 'Payment', 'Amount'],
      plan.map((t, i) => [String(i + 1), { t: `${memberName(group, t.from)}  →  ${memberName(group, t.to)}`, weight: '600' }, { t: money(t.amount), weight: '700' }]),
    )

  if (payments.length) {
    doc.heading('Payments recorded')
    doc.table(
      [{ w: 2 }, { w: 4 }, { w: 2, align: 'right' }, { w: 3 }],
      ['Date', 'From → To', 'Amount', 'Note'],
      payments.map((p) => [dmy(p.date), `${memberName(group, p.from)}  →  ${memberName(group, p.to)}`, money(Math.round(p.amount * 100)), p.settle ? `Settle up${p.note ? ` · ${p.note}` : ''}` : p.note || '']),
    )
  }

  doc.heading('Expenses')
  if (!expenses.length) doc.table([{ w: 1 }], ['Status'], [['No expenses yet.']])
  else
    doc.table(
      [{ w: 1.9 }, { w: 3.1 }, { w: 2 }, { w: 2, align: 'right' }, { w: 3.4 }],
      ['Date', 'Expense', 'Paid by', 'Amount', 'Split between'],
      expenses.map((e) => [
        dmy(e.date),
        { t: `${e.title}${e.eventId && group.events[e.eventId] && !group.events[e.eventId].deleted ? `\n${group.events[e.eventId].name}` : ''}`, weight: '600' },
        memberName(group, e.paidBy),
        { t: money(Math.round(e.amount * 100)), weight: '700' },
        e.split.length === balances.length ? 'Everyone' : e.split.map((id) => memberName(group, id)).join(', '),
      ]),
    )

  // footers
  return finishPdf(doc)
}
