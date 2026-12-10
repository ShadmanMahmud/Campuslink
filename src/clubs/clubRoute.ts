export function individualClubId(path: string) {
  return /^\/clubs\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\/|$)/i.exec(path)?.[1] ?? null
}

export function hasCompactClubContext(section: string) {
  const segments = section.replace(/\/$/, '').split('/')
  return section === '' || section === 'about' || ['members', 'posts'].includes(segments[0]) ||
    (segments[0] === 'events' && segments.length <= 2)
}

export function clubManagementRoute(path: string) {
  const clubId = individualClubId(path)
  if (!clubId) return null
  const [first, second, third] = path.slice('/clubs/'.length + clubId.length).split('/').filter(Boolean)
  if (first === 'manage') return { clubId, section: second ?? 'overview', explicit: true }
  if (first === 'settings' || first === 'officers' || first === 'invitations') return { clubId, section: first, explicit: false }
  if (first === 'my-events' || first === 'event-plans' || first === 'event-proposals' ||
    (first === 'events' && ['manage', 'lifecycle'].includes(third))) return { clubId, section: 'events', explicit: false }
  return null
}
