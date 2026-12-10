type Row = Record<string, unknown>
const fixtureId = (n: number) => '11700000-0000-4000-8000-' + String(n).padStart(12, '0')
export const previewStudent = fixtureId(1)
export const previewClub = fixtureId(11)
export const restrictedClub = fixtureId(12)
export const previewPost = fixtureId(21)
const pages = new Map([
  ['home', previewClub], ['about', previewClub + '/about'], ['restricted', restrictedClub + '/about'],
  ['post', previewClub + '/posts/' + previewPost], ['members', restrictedClub + '/members'],
  ['mine', 'mine'], ['invitations', 'invitations'], ['applications', 'applications'],
])
export const clubPreviewPath = (surface: string | null) => '/clubs' + (surface && pages.has(surface) ? '/' + pages.get(surface) : '')
const leader = fixtureId(2)
const stamp = '2026-11-20T04:00:00Z'
const until = () => new Date(Date.now() + 30 * 86400000).toISOString()
const clubs = [
  [previewClub, 'Design & Makers Society', 'Make things together, from first sketches to prototypes. Drop in for a studio session or share what you are working on.'],
  [restrictedClub, 'Campus Hiking Club', 'Explore nearby trails with student-led walks, practical workshops and weekend outings.'],
  [fixtureId(13), 'Debating Society', 'Build confidence speaking and explore new perspectives through friendly debates and practice rounds.'],
  [fixtureId(14), 'Photography Circle', 'Explore how to tell stories through light and composition on campus walks and in photo critiques.'],
  [fixtureId(15), 'Community Kitchen', 'Cook together and get involved with student-led food initiatives around campus.'],
  [fixtureId(16), 'Film Appreciation Club', 'Discover new directors, watch films together and discuss what makes each story work.'],
].map(([id, name, description]) => ({ id, name, description, status: 'active', leader_id: leader, created_at: stamp }))
const invitations = [{
  id: fixtureId(31), club_id: restrictedClub, recipient_id: previewStudent, purpose: 'renew', status: 'pending',
  duration_months: 6, fee_myr: 15, issued_at: stamp, expires_at: until(), clubs: clubs[1],
}]
const applications: Row[] = ['pending', 'approved', 'rejected', 'withdrawn'].map((status, index) => ({
  id: fixtureId(40 + index), applicant_id: previewStudent, name: ['Campus Zine Collective', 'Community Kitchen', 'Sunday Sketch Club', 'Campus Film Archive'][index],
  description: 'Give students a regular space to meet, share work and plan activities together.',
  status, submitted_at: stamp, reviewed_at: index === 1 || index === 2 ? stamp : null,
  withdrawn_at: index === 3 ? stamp : null, rejection_reason: index === 2 ? 'Please include a proposed meeting schedule.' : null,
  applicant_dismissed_at: null,
}))
const terms: Row[] = [{
  id: fixtureId(51), club_id: restrictedClub, student_id: previewStudent, clubs: clubs[1],
  started_at: stamp, expires_at: until(), ended_at: null, end_reason: null,
}]
const post = {
  post_id: previewPost, club_id: previewClub, club_name: clubs[0].name, author_name: 'Nadia Lim',
  title: 'Open studio on Thursdays', body: 'Bring an idea, a sketch, or a project you would like help with. We have tools and materials for a few small builds.',
  visibility: 'public', created_at: stamp, updated_at: stamp, is_edited: false, version: 1, like_count: 2, comment_count: 0, liked_by_me: false,
}
let reaction: unknown = null

function query(read: () => unknown, error: { code: string } | null = null) {
  const filters: ((row: Row) => boolean)[] = []
  let bounds = [0, Infinity]
  let first = false
  const chain = {
    select: () => chain, abortSignal: () => chain, order: () => chain,
    eq(key: string, value: unknown) { filters.push(row => row[key] === value); return chain },
    is(key: string, value: unknown) { return chain.eq(key, value) },
    in(key: string, values: unknown[]) { filters.push(row => values.includes(row[key])); return chain },
    ilike(key: string, pattern: string) {
      const search = pattern.slice(1, -1).replace(/\\(.)/g, '$1').toLowerCase()
      filters.push(row => String(row[key]).toLowerCase().includes(search))
      return chain
    },
    range(start: number, end: number) { bounds = [start, end + 1]; return chain },
    maybeSingle() { first = true; return chain }, single() { return chain.maybeSingle() },
    then(resolve: (result: { data: unknown; error: { code: string } | null }) => unknown) {
      const result = read()
      const rows = Array.isArray(result) ? result.filter(row => filters.every(test => test(row))).slice(...bounds) : null
      return Promise.resolve(resolve({ data: rows ? first ? rows[0] ?? null : rows : result, error }))
    },
  }
  return chain
}

const settings = clubs.map(club => ({ club_id: club.id, mode: club.id === restrictedClub ? 'restricted' : 'open', duration_months: club.id === restrictedClub ? 6 : null, fee_myr: club.id === restrictedClub ? 15 : 0 }))
const tables: Record<string, Row[]> = {
  clubs, club_membership_invitations: invitations, club_membership_settings: settings, club_membership_terms: terms, club_applications: applications,
}
const postResponses: Record<string, () => unknown> = {
  get_club_post_actions: () => [{ post_id: previewPost, can_edit: false, can_delete: false, can_engage: true }],
  get_club_post: () => [post],
  get_club_post_authors: () => [{ author_id: leader, full_name: post.author_name, position_label: 'Club Leader' }],
  get_club_post_images: () => [{ image_id: fixtureId(61), post_id: previewPost, path: 'preview-studio' }],
  get_club_post_interactions: () => ({ comments_enabled: true, can_engage: true, like_count: reaction === 'like' ? 3 : 2, dislike_count: reaction === 'dislike' ? 1 : 0, comment_count: 0, reaction }),
}
const art = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="520"><rect width="800" height="520" fill="#efe1c8"/><path d="M0 405l800-90v205H0z" fill="#a86a46"/><rect x="120" y="90" width="335" height="305" rx="10" fill="#fff7e8" transform="rotate(-7 120 90)"/><path d="M196 289l106-128 108 142z" fill="none" stroke="#324950" stroke-width="6"/><circle cx="593" cy="205" r="88" fill="#5f7d6f"/><circle cx="593" cy="205" r="61" fill="#b7b994"/><path d="M454 304l194 110" stroke="#243e55" stroke-width="14" stroke-linecap="round"/></svg>'

export const supabase = {
  from: (name: string) => ({
    ...query(() => tables[name] ?? []),
    insert: (row: { name: string; description: string }) => name === 'club_applications'
      ? query(() => {
        applications.unshift({ ...row, id: fixtureId(70 + applications.length), applicant_id: previewStudent,
          status: 'pending', submitted_at: new Date().toISOString(), applicant_dismissed_at: null })
        return null
      })
      : query(() => null, { code: '42501' }),
  }),
  rpc: (name: string, a: Row = {}) => name === 'get_club_event_proposals'
    ? query(() => null, { code: '42501' })
    : query(() => {
    switch (name) {
      case 'get_my_clubs_admin_status': case 'get_my_club_post_tools': case 'has_club_post_image_cleanup': return false
      case 'get_club_leader_names': return (a.p_club_ids as string[]).map(club_id => ({ club_id, leader_name: post.author_name }))
      case 'get_my_club_officer_permissions': return [{ manage_members: false, manage_invitations: false, can_post: false }]
      case 'get_my_club_membership_terms': return a.p_history ? [] : terms
        .filter(row => !a.p_club_id || row.club_id === a.p_club_id)
        .map(row => ({ ...row, as_of: new Date().toISOString() }))
      case 'get_club_member_role_directory': return a.p_club_id === restrictedClub ? [{ member_uuid: leader, full_name: post.author_name, position_label: 'Club Leader', role_kind: 'leader', joined_at: stamp, can_remove: false }] : []
      case 'search_club_posts_feed': return a.p_club_id === previewClub && post.title.toLowerCase().includes(String(a.p_search ?? '').toLowerCase()) ? [post] : []
      case 'set_club_post_reaction': reaction = a.p_reaction; return null
      case 'join_open_club': {
        const club = clubs.find(row => row.id === a.p_club_id)
        if (club && !terms.some(row => row.club_id === club.id)) terms.push({ id: fixtureId(52), club_id: club.id, clubs: club, started_at: stamp, expires_at: null, ended_at: null, end_reason: null })
        return null
      }
      case 'respond_to_club_membership_invitation': {
        const invitation = invitations.find(row => row.id === a.p_invitation_id)
        if (!invitation) return []
        invitation.status = a.p_response === 'accept' ? 'accepted' : 'declined'
        if (invitation.status === 'accepted') terms.push({
          id: fixtureId(53), club_id: invitation.club_id, student_id: previewStudent, clubs: invitation.clubs,
          source_invitation_id: invitation.id, started_at: until(), expires_at: new Date(Date.now() + 210 * 86400000).toISOString(),
          ended_at: null, end_reason: null,
        })
        return [{ invitation_status: invitation.status, already_accepted: false }]
      }
      case 'withdraw_club_application': case 'dismiss_club_application': {
        const application = applications.find(row => row.id === a.p_application_id)
        if (application && name === 'withdraw_club_application') {
          application.status = 'withdrawn'
          application.withdrawn_at = new Date().toISOString()
        } else if (application) application.applicant_dismissed_at = new Date().toISOString()
        return null
      }
      default: return postResponses[name]?.() ?? []
    }
  }),
  storage: { from: () => ({
    async download() {
      const image = new Image()
      image.src = 'data:image/svg+xml,' + encodeURIComponent(art)
      await image.decode()
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
      canvas.getContext('2d')?.drawImage(image, 0, 0)
      return { data: await new Promise<Blob | null>(resolve => canvas.toBlob(resolve)), error: null }
    },
  }) },
}
