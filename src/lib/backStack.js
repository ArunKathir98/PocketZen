// Phone/browser Back button: close the top-most thing first (dialog, sheet, sub-screen), then go
// back to Records, and only from Records leave the app (after a "press back again" hint).
// One guard history entry sits above the app's entry, so Back never leaves by accident.
const layers = [] // close handlers, last = top-most
let base = () => false // returns true when it navigated (e.g. back to Records), false when already at the root
let hintCb = () => {}
let hintUntil = 0
let started = false

export const EXIT_WINDOW_MS = 2500

/** Register something Back should close first. Returns the function that unregisters it. */
export function pushLayer(close) {
  const entry = { close }
  layers.push(entry)
  return () => { const i = layers.indexOf(entry); if (i >= 0) layers.splice(i, 1) }
}
export const setBaseHandler = (fn) => { base = fn }
export const onExitHint = (cb) => { hintCb = cb; return () => { hintCb = () => {} } }

/** What one Back press does. Returns 'layer' | 'page' | 'hint' | 'exit'. */
export function goBack(now = Date.now()) {
  if (layers.length) { layers[layers.length - 1].close(); return 'layer' }
  if (base()) return 'page'
  if (now < hintUntil) return 'exit'
  hintUntil = now + EXIT_WINDOW_MS
  hintCb()
  return 'hint'
}

export function initBackStack() {
  if (started || typeof window === 'undefined') return
  started = true
  const h = window.history
  h.replaceState({ ...(h.state || {}), pzBase: 1 }, '')
  h.pushState({ pzGuard: 1 }, '')
  window.addEventListener('popstate', () => {
    const r = goBack()
    if (r === 'exit') h.back() // second press: really leave
    else h.pushState({ pzGuard: 1 }, '') // stay: put the guard back
  })
}
