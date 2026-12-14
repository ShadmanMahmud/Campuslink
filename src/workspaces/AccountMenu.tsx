import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BadgeCheck, Monitor, ShieldCheck, UserRound } from 'lucide-react'
import { VisualAvatar } from '../ui/VisualMedia'
import { appearances, parseAppearance, useAppearance } from './appearance'
import type { WorkspaceMode } from './workspacePreference'

export default function AccountMenu({ pathname, verifiedStudent, profileName, photoSrc, mode, onWorkspaceChange, children, administrative }: {
  pathname: string
  verifiedStudent: boolean
  profileName?: string | null
  photoSrc?: string
  administrative?: 'administrator' | 'super_administrator'
  mode?: WorkspaceMode
  onWorkspaceChange: (mode: WorkspaceMode) => void
  children: ReactNode
}) {
  const { appearance, selectAppearance } = useAppearance()
  const menu = useRef<HTMLDetailsElement>(null)
  const trigger = useRef<HTMLElement>(null)
  useEffect(() => {
    if (menu.current) menu.current.open = false
  }, [pathname])
  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (menu.current && !menu.current.contains(event.target as Node)) menu.current.open = false
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [])

  return <details ref={menu} className="workspace-account" onBlur={event => {
    if (menu.current && event.relatedTarget instanceof Node && !menu.current.contains(event.relatedTarget)) {
      menu.current.open = false
    }
  }} onKeyDown={event => {
    if (event.key !== 'Escape' || !menu.current?.open || event.defaultPrevented) return
    event.preventDefault()
    menu.current.open = false
    trigger.current?.focus()
  }}>
    <summary ref={trigger} className="workspace-icon workspace-avatar-trigger" aria-label="Account and appearance" title="Account and appearance">
      <VisualAvatar name={profileName} photoSrc={photoSrc} className="workspace-avatar" />
    </summary>
    <div className="workspace-account-panel">
      {(verifiedStudent || administrative) && <div className="workspace-account-identity">
        <div className="workspace-account-profile">
          <VisualAvatar name={profileName} photoSrc={photoSrc} />
          <div>
            <strong>{profileName?.trim() || (administrative ? 'Administrator account' : 'Student account')}</strong>
            <span><BadgeCheck size={13} aria-hidden="true" />{administrative === 'super_administrator' ? 'Super Administrator'
              : administrative === 'administrator' ? 'University Administrator' : 'Verified student'}</span>
          </div>
        </div>
        {verifiedStudent && <Link to="/profile" aria-current={pathname === '/profile' ? 'page' : undefined} onClick={() => {
          if (pathname === '/profile' && menu.current) {
            menu.current.open = false
            trigger.current?.focus()
          }
        }}><UserRound aria-hidden="true" />My Profile</Link>}
        {administrative && <Link to="/clubs/admin/security"><ShieldCheck aria-hidden="true" />Authenticator settings</Link>}
      </div>}
      <label className="workspace-appearance"><span><Monitor size={16} aria-hidden="true" />Appearance</span>
        <select value={appearance} onChange={event => selectAppearance(parseAppearance(event.target.value))}>
          {appearances.map(value => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}
        </select>
      </label>
      {mode && <label className="workspace-selector">Workspace
        <select value={mode} onChange={event => onWorkspaceChange(event.target.value === 'administrator' ? 'administrator' : 'student')}>
          <option value="student">Student Mode</option>
          <option value="administrator">Administrator Mode</option>
        </select>
      </label>}
      <div className="workspace-account-actions">{children}</div>
    </div>
  </details>
}
