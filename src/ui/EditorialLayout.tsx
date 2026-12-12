import { useId, type ReactNode } from 'react'
import './editorial.css'

export function BentoGrid({ children }: { children: ReactNode }) {
  return <div className="cl-bento-container"><div className="cl-bento-grid">{children}</div></div>
}

export function VisualCard({ title, icon, wide = false, tone = 'default', children }: {
  title: string
  icon?: ReactNode
  wide?: boolean
  tone?: 'default' | 'featured'
  children: ReactNode
}) {
  const id = useId()
  return <section className="cl-visual-card" aria-labelledby={id} data-wide={wide || undefined} data-tone={tone}>
    <h2 id={id}>{icon}{title}</h2>
    {children}
  </section>
}

export function EditorialHeader({ title, metadata, media, supporting }: {
  title: string
  metadata?: ReactNode
  supporting?: ReactNode
  media?: ReactNode
}) {
  return <header className="cl-editorial-header">
    <div className="cl-editorial-heading">
      {metadata && <p>{metadata}</p>}
      <h1>{title}</h1>
      {supporting && <p>{supporting}</p>}
    </div>
    {media}
  </header>
}
