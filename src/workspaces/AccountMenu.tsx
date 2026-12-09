import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, BadgeCheck, ChevronDown, Monitor, UserRound } from 'lucide-react'
import { VisualAvatar } from '../ui/VisualMedia'
import { appearances, parseAppearance, useAppearance } from './appearance'
import { secondaryDestinations } from './workspaceNavigation'
import type { WorkspaceMode } from './workspacePreference'

export default function AccountMenu({ studentWorkspace, pathname, verifiedStudent, profileName, mode, onWorkspaceChange, children }: {
  studentWorkspace: boolean
  pathname: string
  verifiedStudent: boolean
  profileName?: string | null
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
      <VisualAvatar name={profileName} className="workspace-avatar" />
      <ChevronDown className="workspace-avatar-chevron" aria-hidden="true" />
    </summary>
    <div className="workspace-account-panel">
      {verifiedStudent && <div className="workspace-account-identity">
        <div className="workspace-account-profile">
          <VisualAvatar name={profileName} />
          <div>
            <strong>{profileName?.trim() || 'Student account'}</strong>
            <span><BadgeCheck size={13} aria-hidden="true" />Verified student</span>
          </div>
        </div>
        <Link to="/profile" aria-current={pathname === '/profile' ? 'page' : undefined} onClick={() => {
          if (pathname === '/profile' && menu.current) {
            menu.current.open = false
            trigger.current?.focus()
          }
        }}><UserRound aria-hidden="true" />My Profile<ArrowUpRight className="workspace-account-arrow" aria-hidden="true" /></Link>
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
      {studentWorkspace && <nav aria-label="More campus sections" className="workspace-secondary">
        {secondaryDestinations.map(({ to, label, icon: Icon }) => <Link key={to} to={to} aria-current={pathname === to ? 'page' : undefined}>
          <Icon aria-hidden="true" />{label}
        </Link>)}
      </nav>}
      <div className="workspace-account-actions">{children}</div>
    </div>
  </details>
}
