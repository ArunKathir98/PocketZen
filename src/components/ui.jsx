import { useEffect, useRef, useState } from 'react'
import { onExitHint, pushLayer } from '../lib/backStack'
import { X } from 'lucide-react'
import logo from '../assets/logo.png'

export const Logo = ({ className = 'logo-lg', alt = 'PocketZen' }) => <img src={logo} className={className} alt={alt} />

// stack of open modals: only the top one reacts to Escape, and scrolling stays locked until all are closed
const openModals = []

export function Modal({ title, onClose, children, footer }) {
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const id = Symbol('modal')
    openModals.push(id)
    const onKey = (e) => e.key === 'Escape' && openModals[openModals.length - 1] === id && closeRef.current()
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    const unlayer = pushLayer(() => closeRef.current())
    return () => {
      unlayer()
      document.removeEventListener('keydown', onKey)
      openModals.splice(openModals.indexOf(id), 1)
      if (!openModals.length) document.body.style.overflow = ''
    }
  }, [])
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="grab" />
        <div className="row between" style={{ marginBottom: 12 }}>
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {children}
        {footer && <div style={{ marginTop: 18 }}>{footer}</div>}
      </div>
    </div>
  )
}

/** "Press back again to exit" toast, shown when Back is pressed on the Records page. */
export function BackHint() {
  const [on, setOn] = useState(false)
  useEffect(() => {
    let t
    const off = onExitHint(() => { setOn(true); clearTimeout(t); t = setTimeout(() => setOn(false), 2400) })
    return () => { off(); clearTimeout(t) }
  }, [])
  return on ? <div className="back-hint" role="status">Press back again to exit</div> : null
}

export const Toggle = ({ on, onChange, label }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} className={`toggle ${on ? 'on' : ''}`} onClick={() => onChange(!on)} />
)

export const Empty = ({ emoji, title, text, action }) => (
  <div className="empty card">
    <div className="em">{emoji}</div>
    <h3>{title}</h3>
    <p>{text}</p>
    {action && <div style={{ marginTop: 16 }}>{action}</div>}
  </div>
)

export const GoogleG = () => (
  <svg width="22" height="22" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.5l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z" />
    <path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z" />
    <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
  </svg>
)
