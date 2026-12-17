import { PanelLeftClose, PanelLeftOpen, Menu, X } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { IconButton } from '../ui/CompactControls'
import { governanceAccountsEnabled } from '../auth/accountContext'
import { administratorDestinations, protectedDecisionsDestination, superAdministratorDestination } from './workspaceNavigation'
import { workspacePathname } from './workspacePreference'
import './administratorWorkspace.css'

function administratorSection(path: string, search: string, superAdministrator: boolean) {
  const pathName = workspacePathname(path)
  if (superAdministrator && pathName === superAdministratorDestination.to) return pathName
  if (superAdministrator && pathName === '/clubs/admin/audit' && new URLSearchParams(search).get('protected') === 'true') {
    return protectedDecisionsDestination.to
  }
  if (pathName.startsWith('/clubs/admin/messages/moderation') || pathName.startsWith('/clubs/admin/messages/reports')) return '/clubs/admin/announcements'
  return administratorDestinations.find(({ to }) => pathName === to || (to !== '/clubs/admin' && pathName.startsWith(to + '/')))?.to
}

function Destinations({ preview, onSelect, hidden, superAdministrator }: { preview: boolean; onSelect?: () => void; hidden?: boolean; superAdministrator: boolean }) {
  const { pathname, search } = useLocation()
  const active = administratorSection(pathname, search, superAdministrator)
  return <nav aria-label={hidden ? 'Mobile administrator tools' : 'Administrator tools'} className="admin-nav">
    {administratorDestinations.filter(item => !governanceAccountsEnabled || superAdministrator || preview || item.to !== '/clubs/admin/audit').map(item => {
      const { to, label, icon: Icon } = item
      return 'preview' in item && !preview
        ? <span key={to} className="admin-nav-disabled" aria-disabled="true" title={label + ' · Preview only'}><Icon aria-hidden="true" /><span>{label}</span><small>Preview</small></span>
        : <Link key={to} to={to} aria-label={label} title={label} aria-current={active === to ? 'page' : undefined} onClick={onSelect}>
          <Icon aria-hidden="true" /><span>{label}</span>
        </Link>
    })}
    {superAdministrator && [protectedDecisionsDestination, superAdministratorDestination].map(({to,label,icon:Icon}) =>
      <Link key={to} to={to} onClick={onSelect} aria-current={active === to ? 'page' : undefined} aria-label={label} title={label}>
        <Icon aria-hidden="true" /><span>{label}</span>
      </Link>)}
  </nav>
}

export default function AdminNavigation({ compact, toggle, preview, superAdministrator = false }: { compact: boolean; toggle: () => void; preview: boolean; superAdministrator?: boolean }) {
  const dialogId = useId()
  const drawer = useRef<HTMLDialogElement>(null)
  const mobileTrigger = useRef<HTMLButtonElement>(null)
  const navigating = useRef(false)
  const { pathname, search } = useLocation()
  useEffect(() => {
    if (drawer.current?.open) drawer.current.close()
  }, [pathname, search])
  function select() {
    navigating.current = true
    drawer.current?.close()
  }
  return <aside className="admin-navigation">
    <div className="admin-rail">
      <div className="admin-rail-heading"><span>University tools</span>
        <IconButton label={compact ? 'Expand administrator sidebar' : 'Collapse administrator sidebar'} onClick={toggle}>
          {compact ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
        </IconButton>
      </div>
      <Destinations preview={preview} superAdministrator={superAdministrator} />
    </div>
    <div className="admin-mobile-bar">
      <button ref={mobileTrigger} type="button" className="workspace-icon" aria-haspopup="dialog" aria-controls={dialogId}
        aria-label="Open administrator navigation" title="Open administrator navigation" onClick={() => drawer.current?.showModal()}><Menu size={20} aria-hidden="true" /></button>
      <span>{[...administratorDestinations,protectedDecisionsDestination,superAdministratorDestination].find(item => item.to === administratorSection(pathname, search, superAdministrator))?.label ?? 'University Administration'}</span>
    </div>
    <dialog className="admin-drawer" ref={drawer} id={dialogId} aria-labelledby={dialogId + '-title'}
      onClose={() => {
        if (navigating.current) document.getElementById('workspace-content')?.focus()
        else mobileTrigger.current?.focus()
        navigating.current = false
      }}
      onClick={event => { if (event.target === drawer.current && event.clientX >= drawer.current.getBoundingClientRect().right) drawer.current.close() }}>
      <header><h2 id={dialogId + '-title'}>University Administration</h2>
        <IconButton label="Close administrator navigation" onClick={() => drawer.current?.close()}><X size={18} aria-hidden="true" /></IconButton></header>
      <Destinations preview={preview} superAdministrator={superAdministrator} onSelect={select} hidden />
    </dialog>
  </aside>
}
