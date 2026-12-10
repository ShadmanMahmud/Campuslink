import { useCallback } from 'react'
import { Link, useMatch } from 'react-router-dom'
import useAsyncLoad from '../lib/useAsyncLoad'
import { getClub } from './clubsApi'
import { individualClubId } from './clubRoute'
import useClubRefresh from './useClubRefresh'
export default function ClubActivityNavigation() {
  const match = useMatch('/clubs/:clubId/*')
  const clubId = individualClubId(match?.pathname ?? '')
  return clubId ? <ClubNavigation key={clubId} clubId={clubId} home={!match?.params['*'] || match?.params['*'] === 'about'} management={! ['', 'events', 'posts'].includes(match?.params['*']?.split('/')[0] ?? '')} /> : null
}
function ClubNavigation({ clubId, management, home }: { clubId: string; management: boolean; home: boolean }) {
  const load = useCallback((signal: AbortSignal) => getClub(clubId, signal), [clubId])
  const focus = useClubRefresh()
  const read = useAsyncLoad(load, 'Club unavailable.', focus.revision)
  return <><nav className="club-breadcrumb" aria-label="Breadcrumb"><Link to="/clubs">Clubs &amp; Societies</Link>{!home && <><span aria-hidden="true"> / </span><Link to={`/clubs/${clubId}`}>{read?.data?.name ?? 'Club'}</Link></>}</nav>
    <nav className={`clubs-nav club-home-tabs${!management || home ? ' student-club-nav' : ''}`} aria-label="Club sections"><Link aria-current={!management ? 'page' : undefined} to={`/clubs/${clubId}`}>Club Home</Link><Link aria-current={management ? 'page' : undefined} to={`/clubs/${clubId}/about`}>About &amp; Management</Link></nav></>
}
