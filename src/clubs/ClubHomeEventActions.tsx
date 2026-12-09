import { CalendarPlus } from 'lucide-react'
import { useCallback } from 'react'
import { Link } from 'react-router-dom'
import { getProposals } from './events/eventProposalsApi'
import useEventRead from './events/useEventRead'
import useClubRefresh from './useClubRefresh'

export default function ClubHomeEventActions({ clubId, leaderId, active, userId }: { clubId: string; leaderId: string | null; active: boolean; userId: string }) {
  const focus = useClubRefresh()
  // This private read uses the exact proposal-role gate, not membership powers.
  const load = useCallback(async (signal: AbortSignal) => {
    if (!active || !leaderId) return false
    await getProposals(clubId, 'pending_concept', { limit: 1, offset: 0 }, signal)
    return true
  }, [active, leaderId, clubId])
  const read = useEventRead(userId, load, focus.revision)
  if (!read?.data) return null
  return <div className="clubs-actions"><Link className="activity-icon-button" aria-label={leaderId === userId ? 'Create Event' : 'Propose Event'} title={leaderId === userId ? 'Create Event' : 'Propose Event'} to={leaderId === userId ? `/clubs/${clubId}/event-plans/new` : `/clubs/${clubId}/event-proposals/new`}><CalendarPlus size={18} aria-hidden="true" /></Link></div>
}
