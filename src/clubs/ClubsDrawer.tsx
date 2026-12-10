import { CalendarDays, CalendarCheck, ChevronRight, Compass, FileText, Mail, PanelLeftOpen, Radio, Users, X } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { IconButton } from '../ui/CompactControls'

const destinations = [
  ['/clubs', 'Explore Clubs', Compass], ['/clubs/mine', 'My Clubs', Users],
  ['/clubs/events', 'Club Events', CalendarDays], ['/clubs/my-events', 'My Events', CalendarCheck],
  ['/clubs/event-updates', 'Event Updates', Radio], ['/clubs/invitations', 'My Invitations', Mail],
  ['/clubs/applications', 'My Applications', FileText],
] as const

export default function ClubsDrawer() {
  const location = useLocation()
  const active = destinations.find(([to]) => to === location.pathname)
  const panel = useRef<HTMLDialogElement>(null)
  const launch = useRef<HTMLDivElement>(null)
  const id = useId()
  const focusTrigger = () => launch.current?.querySelector('button')?.focus()
  useEffect(() => {
    if (location.state?.fromClubsDrawer) launch.current?.querySelector('button')?.focus()
  }, [location.key, location.state])

  return <div className="clubs-drawer-launch" ref={launch}>
    <IconButton label="Open Clubs & Societies navigation" aria-haspopup="dialog" aria-controls={id}
      onClick={() => panel.current?.showModal()}><PanelLeftOpen size={18} aria-hidden="true" /></IconButton>
    {active && <span aria-hidden="true">{active[1]}</span>}
    <dialog id={id} ref={panel} className="clubs-drawer" aria-labelledby={id + '-title'} onClose={focusTrigger}
      onClick={event => {
        if (event.target !== event.currentTarget) return
        const box = event.currentTarget.getBoundingClientRect()
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) {
          event.currentTarget.close()
        }
      }}>
      <header><h2 id={id + '-title'}>Clubs &amp; Societies</h2><IconButton label="Close navigation"
        onClick={() => panel.current?.close()}><X size={18} aria-hidden="true" /></IconButton></header>
      <nav aria-label="Clubs and Societies">
        {destinations.map(([to, label, Icon]) => <NavLink key={to} end to={to} state={{ fromClubsDrawer: true }}
          onClick={event => { if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) panel.current?.close() }}>
          <Icon size={18} aria-hidden="true" /><span>{label}</span><ChevronRight size={14} aria-hidden="true" />
        </NavLink>)}
      </nav>
    </dialog>
  </div>
}
