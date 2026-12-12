import { useCallback } from 'react'
import { Link, useMatch } from 'react-router-dom'
import useAsyncLoad from '../lib/useAsyncLoad'
import { getClub } from './clubsApi'
import { hasCompactClubContext, individualClubId } from './clubRoute'
import { useClubMemberNavigation } from './clubCommunicationApi'
import useClubRefresh from './useClubRefresh'
export default function ClubActivityNavigation() {
  const match = useMatch('/clubs/:clubId/*')
  const clubId = individualClubId(match?.pathname ?? '')
  const section = match?.params['*'] ?? ''
  return clubId ? <ClubNavigation key={clubId} clubId={clubId} home={!section || section === 'about'}
    section={section.split('/')[0]} compact={hasCompactClubContext(section)} /> : null
}
function ClubNavigation({ clubId, section, home, compact }: { clubId: string; section: string; home: boolean; compact: boolean }) {
  const load = useCallback((signal: AbortSignal) => getClub(clubId, signal), [clubId])
  const focus = useClubRefresh()
  const member = useClubMemberNavigation(clubId)
  const read = useAsyncLoad(load, 'Club unavailable.', focus.revision)
  const breadcrumb = <nav className="club-breadcrumb" aria-label="Breadcrumb"><Link to="/clubs">Clubs &amp; Societies</Link>{!home && <><span aria-hidden="true"> / </span><Link to={`/clubs/${clubId}`}>{read?.data?.name ?? 'Club'}</Link></>}</nav>
  const base = '/clubs/' + clubId
  const tabs = <nav className="clubs-nav club-home-tabs student-club-nav" aria-label="Club sections">
    <Link aria-current={!section ? 'page' : undefined} to={base}>Club Home</Link>
    <Link aria-current={section==='posts' ? 'page' : undefined} to={base+'/posts'}>Announcements</Link>
    <Link aria-current={section==='events' ? 'page' : undefined} to={base+'/events'}>Events</Link>
    {member && <Link aria-current={section==='members' ? 'page' : undefined} to={base+'/members'}>Members</Link>}
    <Link aria-current={section==='about' ? 'page' : undefined} to={base+'/about'}>About</Link>
  </nav>
  return compact ? <header className="student-club-context">{breadcrumb}{tabs}</header> : <>{breadcrumb}{tabs}</>
}
