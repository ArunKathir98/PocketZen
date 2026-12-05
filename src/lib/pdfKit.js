// Shared building blocks for PDFs made in the browser (group summary, exported reports).
// Pages are drawn on a canvas (so every language and the currency symbol render correctly) and packed into a PDF.
import logoUrl from '../assets/logo.png'

export { logoUrl }
export const W = 794 // A4 at 96dpi
export const H = 1123
export const M = 44
export const S = 2 // render scale
export const FONT = "'Segoe UI', system-ui, -apple-system, Roboto, 'Noto Sans', Arial, sans-serif"
export const INK = '#0b2b33'
export const MUTED = '#5c7780'
export const GREEN = '#0b8f68'
export const RED = '#d6394f'

export const loadImage = (src) =>
  new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })

export class Doc {
  constructor() {
    this.pages = []
    this.newPage()
  }

  newPage() {
    const c = document.createElement('canvas')
    c.width = W * S
    c.height = H * S
    const ctx = c.getContext('2d')
    ctx.scale(S, S)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, W, H)
    this.pages.push({ c, ctx })
    this.ctx = ctx
    this.y = M
  }

  font(size, weight = '400') {
    this.ctx.font = `${weight} ${size}px ${FONT}`
  }

  need(h) {
    if (this.y + h > H - M - 24) this.newPage()
  }

  /** Word-wrap `text` to `maxW`, breaking very long words by character. */
  wrap(text, maxW, size, weight = '400') {
    this.font(size, weight)
    const lines = []
    for (const para of String(text || '').split('\n')) {
      let line = ''
      for (const word of para.split(' ')) {
        let w = word
        while (this.ctx.measureText(w).width > maxW) {
          let cut = w.length - 1
          while (cut > 1 && this.ctx.measureText(w.slice(0, cut)).width > maxW) cut -= 1
          if (line) { lines.push(line); line = '' }
          lines.push(w.slice(0, cut))
          w = w.slice(cut)
        }
        const test = line ? `${line} ${w}` : w
        if (this.ctx.measureText(test).width <= maxW) line = test
        else { lines.push(line); line = w }
      }
      lines.push(line)
    }
    return lines.length ? lines : ['']
  }

  text(str, x, y, { size = 12, weight = '400', color = INK, align = 'left' } = {}) {
    this.font(size, weight)
    this.ctx.fillStyle = color
    this.ctx.textAlign = align
    this.ctx.textBaseline = 'alphabetic'
    this.ctx.fillText(str, x, y)
  }

  heading(title) {
    this.need(46)
    this.y += 14
    this.text(title, M, this.y + 14, { size: 15, weight: '700' })
    this.ctx.fillStyle = '#d8ece9'
    this.ctx.fillRect(M, this.y + 22, W - 2 * M, 1.5)
    this.y += 34
  }

  /** cols: [{ w, align }], head: string[], rows: (string | { t, color, weight })[][] */
  table(cols, head, rows) {
    const total = W - 2 * M
    const sum = cols.reduce((a, c) => a + c.w, 0)
    const widths = cols.map((c) => (c.w / sum) * total)
    const pad = 6
    const lh = 15
    const drawHead = () => {
      this.need(30)
      this.ctx.fillStyle = '#eef8f6'
      this.ctx.fillRect(M, this.y, total, 24)
      let x = M
      head.forEach((h, i) => {
        const al = cols[i].align || 'left'
        this.text(h, al === 'right' ? x + widths[i] - pad : x + pad, this.y + 16, { size: 10.5, weight: '700', color: MUTED, align: al })
        x += widths[i]
      })
      this.y += 24
    }
    drawHead()
    rows.forEach((row, ri) => {
      const cells = row.map((cell, i) => {
        const o = typeof cell === 'object' ? cell : { t: cell }
        return { ...o, lines: this.wrap(o.t, widths[i] - pad * 2, 11.5, o.weight || '400') }
      })
      const h = Math.max(...cells.map((c) => c.lines.length)) * lh + 10
      if (this.y + h > H - M - 24) {
        this.newPage()
        drawHead()
      }
      if (ri % 2) {
        this.ctx.fillStyle = '#f8fcfb'
        this.ctx.fillRect(M, this.y, total, h)
      }
      let x = M
      cells.forEach((c, i) => {
        const al = cols[i].align || 'left'
        c.lines.forEach((ln, li) => this.text(ln, al === 'right' ? x + widths[i] - pad : x + pad, this.y + 17 + li * lh, { size: 11.5, weight: c.weight || '400', color: c.color || INK, align: al }))
        x += widths[i]
      })
      this.y += h
    })
    this.y += 4
  }
}

export const canvasToJpeg = (c) =>
  new Promise((resolve) => c.toBlob(async (b) => resolve(new Uint8Array(await b.arrayBuffer())), 'image/jpeg', 0.92))

/** Adds the footer and page numbers to every page, then packs the document into a PDF Blob. */
export async function finishPdf(doc) {
  doc.pages.forEach(({ ctx: c }, i) => {
    c.fillStyle = MUTED
    c.font = `500 10px ${FONT}`
    c.textAlign = 'left'
    c.fillText('PocketZen · Your Money. Your Control.', M, H - 26)
    c.textAlign = 'right'
    c.fillText(`Page ${i + 1} of ${doc.pages.length}`, W - M, H - 26)
  })
  const jpegs = await Promise.all(doc.pages.map(async ({ c }) => ({ bytes: await canvasToJpeg(c), w: c.width, h: c.height })))
  return pdfFromJpegs(jpegs)
}

/** Minimal PDF writer: one JPEG image per A4 page. */
export function pdfFromJpegs(pages) {
  const enc = new TextEncoder()
  const chunks = []
  const offsets = []
  let pos = 0
  const push = (u8) => { chunks.push(u8); pos += u8.length }
  const str = (s) => push(enc.encode(s))
  const obj = (n, fn) => { offsets[n] = pos; str(`${n} 0 obj\n`); fn(); str('\nendobj\n') }

  push(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])) // %PDF-1.4 + binary marker
  const PW = 595.28
  const PH = 841.89
  const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')
  obj(1, () => str('<< /Type /Catalog /Pages 2 0 R >>'))
  obj(2, () => str(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`))
  pages.forEach((p, i) => {
    const page = 3 + i * 3
    const img = page + 1
    const content = page + 2
    obj(page, () => str(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im0 ${img} 0 R >> >> /Contents ${content} 0 R >>`))
    obj(img, () => {
      str(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`)
      push(p.bytes)
      str('\nendstream')
    })
    obj(content, () => {
      const cs = `q ${PW} 0 0 ${PH} 0 0 cm /Im0 Do Q`
      str(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`)
    })
  })
  const count = 3 + pages.length * 3
  const xref = pos
  str(`xref\n0 ${count}\n0000000000 65535 f \n`)
  for (let n = 1; n < count; n += 1) str(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`)
  str(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`)
  return new Blob(chunks, { type: 'application/pdf' })
}


/** Share a file through the phone's share sheet when it accepts files, otherwise download it. Resolves 'shared' | 'downloaded' | 'cancelled'. */
/** Whether this phone/browser will share this kind of file (Chrome only allows a short list of types, e.g. not .xlsx). */
export const canShareFiles = (files) => {
  try { return !!navigator.canShare?.({ files }) } catch { return false }
}

/** Share several files at once. Resolves 'shared' | 'cancelled' | 'unsupported'. */
export async function shareFiles(files, title) {
  if (!canShareFiles(files)) return 'unsupported'
  try {
    await navigator.share({ files, title })
    return 'shared'
  } catch (e) {
    return e?.name === 'AbortError' ? 'cancelled' : 'unsupported'
  }
}

export async function shareOrDownloadFile(blob, filename, { share = true } = {}) {
  const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' })
  if (share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename })
      return 'shared'
    } catch (e) {
      if (e?.name === 'AbortError') return 'cancelled'
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
  return 'downloaded'
}
