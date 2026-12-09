import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from 'react'
import { Search, X, ChevronLeft, ChevronRight } from 'lucide-react'
import './controls.css'

export function IconButton({ label, children, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; children: ReactNode }) {
  return <button type="button" {...props} className={`cl-icon-button activity-icon-button ${className}`} aria-label={label} title={props.title ?? label}>{children}</button>
}
export function CompactSearch({ value, change, label }: { value: string; change: (value: string) => void; label: string }) {
  const [open, setOpen] = useState(false)
  const input = useRef<HTMLInputElement>(null), toggle = useRef<HTMLButtonElement>(null)
  const id = useId()
  useEffect(() => { if (open) input.current?.focus() }, [open])
  const close = () => { setOpen(false); toggle.current?.focus() }
  return <div className="cl-search activity-search">
    <button ref={toggle} type="button" className={`cl-icon-button activity-icon-button ${value ? 'is-active' : ''}`} aria-label={label} title={value ? `${label}: ${value}` : label} aria-expanded={open} aria-controls={id} onClick={() => open ? close() : setOpen(true)}><Search size={18} aria-hidden="true" />{value && <span className="activity-search-dot" aria-hidden="true" />}</button>
    {open && <div className="activity-search-field" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); close() } }}><label className="activity-sr-only" htmlFor={id}>{label}</label><input ref={input} id={id} type="search" value={value} maxLength={160} placeholder={label} onChange={event => change(event.target.value)} />{value && <IconButton label="Clear search" onClick={() => { change(''); input.current?.focus() }}><X size={16} aria-hidden="true" /></IconButton>}<IconButton label="Close search" onClick={close}><X size={16} aria-hidden="true" /></IconButton></div>}
    {!open && value && <span className="activity-sr-only">Search filter active: {value}</span>}
  </div>
}
export function CompactPages({ page, more, busy, change, label = 'Page navigation', previous = 'Previous', next = 'Next' }: { page: number; more: boolean; busy?: boolean; change: (page: number) => void; label?: string; previous?: string; next?: string }) {
  if (!page && !more) return null
  return <nav className="cl-pages activity-pages" aria-label={label}><IconButton label={previous} disabled={busy || !page} onClick={() => change(page - 1)}><ChevronLeft size={18} aria-hidden="true" /></IconButton><span>Page {page + 1}</span><IconButton label={next} disabled={busy || !more} onClick={() => change(page + 1)}><ChevronRight size={18} aria-hidden="true" /></IconButton></nav>
}
export function CompactToolbar({ children, className = '', ...props }: HTMLAttributes<HTMLDivElement>) {
 return <div role="group" {...props} className={`cl-toolbar ${className}`}>{children}</div>
}
