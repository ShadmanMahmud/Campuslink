import { useState } from 'react'
import { UserRound } from 'lucide-react'
import './editorial.css'

export function VisualAvatar({ name, className = '', photoSrc }: {
  name?: string | null
  className?: string
  photoSrc?: string
}) {
  const [failedSrc, setFailedSrc] = useState<string>()
  const initials = name?.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase()
  return <span className={`cl-visual-avatar ${className}`.trim()} aria-hidden="true">
    {photoSrc && photoSrc !== failedSrc
      ? <img src={photoSrc} alt="" onError={() => setFailedSrc(photoSrc)} />
      : initials || <UserRound size={20} />}
  </span>
}

export function CampusGraphic() {
  return <svg className="cl-campus-graphic" viewBox="0 0 420 240" preserveAspectRatio="xMidYMid slice"
    aria-hidden="true" focusable="false">
    <path fill="currentColor" opacity=".12" d="M222 0h198v240H322V112z"/>
    <circle cx="330" cy="86" r="58" fill="var(--cl-editorial-art-accent)" opacity=".82"/>
    <path fill="currentColor" opacity=".32" d="M66 240V104l91-45v181zm101 0V63l97 48v129z"/>
    <path fill="var(--cl-editorial-banner)" d="M130 240v-62a29 29 0 0 0-58 0v62zm92 0v-52a22 22 0 0 0-44 0v52z"/>
    <path fill="currentColor" opacity=".34" d="M272 240V132l66-38v146zm75 0V98l73 35v107z"/>
    <path d="M157 59v181m181-146v146M47 240V93l110-54 107 53m-99 27 99 46m-99-24 99 46m-90 53 246-91m-208 91 208-71m-167 71 167-54" fill="none" stroke="var(--cl-editorial-art-accent)" strokeWidth="1.2" opacity=".64"/>
    <path d="M44 44h22m-11-11v22m316 66h18m-9-9v18" stroke="var(--cl-editorial-art-accent)" strokeWidth="1.5" opacity=".7"/>
  </svg>
}

export function EditorialMedia({ photo }: { photo?: { src: string; alt: string } }) {
  return <div className="cl-editorial-media">
    <CampusGraphic />
    {photo && <img key={photo.src} src={photo.src} alt={photo.alt} width={420} height={240}
      onError={event => { event.currentTarget.hidden = true }} />}
  </div>
}
