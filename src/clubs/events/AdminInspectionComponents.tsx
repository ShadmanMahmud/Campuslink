import { useCallback, useState } from 'react'
import { getAdminClubChoices } from './adminClubChoices'
import { useAdminEventRead } from './useAdminEvent'
import { malaysiaDate } from './studentEventPresentation'

export function AdminClubFilter({ userId, value, change, revision, compact }: { userId: string; value: string; change: (id: string) => void; revision: number; compact?: boolean }) {
  const [page, setPage] = useState(0)
  const load = useCallback((signal: AbortSignal) => getAdminClubChoices(page, signal), [page])
  const read = useAdminEventRead(userId, load, revision)
  return <section aria-label="Club filter"><label><span className={compact ? 'activity-sr-only' : undefined}>Filter by Club</span><select value={value} onChange={e => change(e.target.value)}><option value="">All Clubs</option>{value && !read?.data?.some(club => club.id === value) && <option value={value}>Selected Club</option>}{read?.data?.slice(0, 20).map(club => <option key={club.id} value={club.id}>{club.name} ({club.status})</option>)}</select></label>{!read && <p role="status">Loading Club choices…</p>}{read?.error && <p role="alert">{read.error}</p>}{(page>0 || (read?.data?.length??0)>20) && <div className="clubs-actions"><button disabled={!page || !read} onClick={() => setPage(p => p - 1)}>Previous Club Choices</button><span>Club choices page {page + 1}</span><button disabled={!read || (read.data?.length ?? 0) <= 20} onClick={() => setPage(p => p + 1)}>More Club Choices</button></div>}</section>
}

type InspectedArrangement = { title: string; description: string; audience: string; campus_kind: string; registration_mode: string; fee_myr: number; starts_at?: string; ends_at?: string; venue_id?: string | null; external_location?: string | null; expected_attendance?: number; capacity?: number }
export function ArrangementInspection({ data }: { data: InspectedArrangement }) {
  return <article className="clubs-card"><h4>{data.title}</h4><p className="proposal-body">{data.description}</p><p>Audience: {data.audience === 'officers' ? 'Officer-only' : data.audience === 'club' ? 'Club-only' : 'Public'} · {data.campus_kind === 'on_campus' ? 'On-campus' : 'Off-campus'}</p>{data.starts_at && data.ends_at && <p>{malaysiaDate(data.starts_at)} – {malaysiaDate(data.ends_at)} (Asia/Kuala_Lumpur)</p>}{data.external_location && <p>Location: {data.external_location}</p>}{data.venue_id && <p>University venue reference retained internally. Use Venue Management to inspect venue names and bookings.</p>}{data.expected_attendance !== undefined && <p>Expected attendance {data.expected_attendance} · Maximum capacity {data.capacity}</p>}<p>{data.registration_mode === 'open' ? 'Open registration' : 'Invitation-only'} · Informational fee RM {data.fee_myr.toFixed(2)}</p></article>
}
