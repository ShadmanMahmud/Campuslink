export function individualClubId(path: string) {
  return /^\/clubs\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\/|$)/i.exec(path)?.[1] ?? null
}

export function hasCompactClubContext(section: string) {
  const segments = section.replace(/\/$/, '').split('/')
  return section === '' || section === 'about' || ['members', 'posts'].includes(segments[0]) ||
    (segments[0] === 'events' && segments.length <= 2)
}
