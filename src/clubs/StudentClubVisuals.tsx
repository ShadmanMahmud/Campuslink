import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { StatusBadge } from '../ui/InteractionControls'
import { VisualAvatar } from '../ui/VisualMedia'
import { IdentityPhotoSlot } from '../photos/IdentityPhotoSlot'
import type { Club } from './clubsApi'
import './student-clubs.css'

const tones = ['blue', 'sage', 'amber'] as const
const avatarName = (name: string) => name.replace(/[^\p{L}\p{N}\s]/gu, ' ')

function ClubCover({ name, banner = false, photoSrc, editor }: { name: string; banner?: boolean; photoSrc?: string; editor?: ReactNode }) {
  const tone = banner ? 'blue' : tones[[...name].reduce((total, char) => total + (char.codePointAt(0) ?? 0), 0) % tones.length]
  return <div className="student-club-cover" data-tone={tone}>
    <svg viewBox="0 0 480 200" preserveAspectRatio="xMidYMid slice" focusable="false" aria-hidden="true">
      {tone === 'sage' ? <>
        <circle cx="337" cy="80" r="53" fill="currentColor" opacity=".16" />
        <path d="M0 186c82-42 122-148 215-148 84 0 126 118 265 115v47H0z" fill="currentColor" opacity=".12" />
        <path d="M-15 194C116 125 127 65 218 60c109-6 127 118 273 94M-8 170C105 140 163 97 220 96c96-2 143 90 270 80M70 60h24M82 48v24" stroke="currentColor" opacity=".56" fill="none" />
      </> : tone === 'amber' ? <>
        <path d="M311 8l83 82-83 83-83-83z" fill="currentColor" opacity=".19" />
        <path d="M376 62l82 82-82 83-83-83z" fill="currentColor" opacity=".12" />
        <path d="M-25 176c117-68 182-83 301-62 88 16 148 13 226-47M-22 193c116-68 182-83 300-62 88 16 148 13 226-47M287 36l74 74-74 74-74-74zM97 65h22m-11-11v22" stroke="currentColor" opacity=".53" fill="none" />
      </> : <>
      <circle cx="352" cy="82" r="58" fill="currentColor" opacity=".19" />
      <path d="M-22 178C72 51 161 34 245 64s114 91 258-9v145H-22z" fill="currentColor" opacity=".09" />
      <path d="M-22 198C78 98 162 76 242 105c83 30 133 79 260-36M118 200l144-131 102 92 123-104" stroke="currentColor" opacity=".44" fill="none" />
      <path d="M178 200v-73a36 36 0 0 1 72 0v73zm84 0v-102a46 46 0 0 1 92 0v102z" fill="currentColor" opacity=".24" />
      <path d="M263 199V97a45 45 0 0 1 90 0v102M45 66h24M57 54v24m334 34h18m-9-9v18" stroke="currentColor" fill="none" opacity=".7" />
      </>}
    </svg>
    {photoSrc && <img key={photoSrc} src={photoSrc} alt="" onError={event => { event.currentTarget.hidden = true }} />}
    {editor}
  </div>
}

export function StudentClubStatus({ status, label }: { status: string; label?: string }) {
  const tone = ['active', 'approved', 'accepted', 'current'].includes(status) ? 'success'
    : ['pending', 'suspended', 'hold', 'scheduled'].includes(status) ? 'warning'
      : ['rejected', 'restricted'].includes(status) ? 'error' : 'neutral'
  return <StatusBadge state={status} tone={tone}>{label ?? status[0].toUpperCase() + status.slice(1)}</StatusBadge>
}

export function ClubDiscoveryBanner() {
  return <header className="student-club-discovery">
    <div>
      <h2 id="clubs-explore-title">Explore Clubs</h2>
      <p>Find people who share your interests at Taylor’s.</p>
    </div>
    <ClubCover name="Campus discovery" banner />
  </header>
}

export function ClubBrandAvatar({ club, userId, className }: {
  club?: { id: string; name: string; status: string } | null; userId?: string; className?: string
}) {
  return <IdentityPhotoSlot kind="club_avatar" actorId={club?.status === 'active' ? userId : undefined} subject={club?.id ?? ''} label="Club logo">
    {photoSrc => <VisualAvatar name={club && avatarName(club.name)} className={className ?? 'club-brand-avatar'} photoSrc={photoSrc} />}
  </IdentityPhotoSlot>
}

export function StudentClubCard({ club, userId, led, membership }: { club: Club; userId: string; led: boolean; membership?: string }) {
  return <article className="student-club-card">
    <Link to={`/clubs/${club.id}`} className="student-club-card-link">
      <IdentityPhotoSlot kind="club_cover" actorId={club.status === 'active' ? userId : undefined} subject={club.id} label="Club cover">
        {photoSrc => <ClubCover name={club.name} photoSrc={photoSrc} />}
      </IdentityPhotoSlot>
      <div className="student-club-card-body">
        <ClubBrandAvatar club={club} userId={userId} className="student-club-logo" />
        <h3>{club.name}</h3>
        <p className="club-directory-preview">{club.description}</p>{membership && <small>{membership}</small>}
      </div>
    </Link>
    {(led || club.status !== 'active') && <div className="student-club-card-status">
      {led && <StudentClubStatus status="leader" label="Club Leader" />}
      <StudentClubStatus status={club.status} />
    </div>}
  </article>
}

export function StudentClubHero({ club, userId, membership }: { club: Club; userId?: string; membership?: ReactNode }) {
  const actorId = club.status === 'active' ? userId : undefined
  return <IdentityPhotoSlot kind="club_cover" actorId={actorId} subject={club.id} label="Club cover" manage>
    {(coverSrc, coverControls) => <IdentityPhotoSlot kind="club_avatar" actorId={actorId} subject={club.id} label="Club logo" manage>
      {(logoSrc, logoControls) => <header className="student-club-hero">
        <ClubCover name={club.name} photoSrc={coverSrc} editor={coverControls} />
        <div className="student-club-hero-content">
          <div className="student-club-logo-anchor">
            <VisualAvatar name={avatarName(club.name)} className="student-club-logo" photoSrc={logoSrc} />
            {logoControls}
          </div>
          <div className="student-club-hero-copy">
            <div><h2>{club.name}</h2><StudentClubStatus status={club.status} /></div>
            <p className="clubs-description">{club.description}</p>
            {membership}
          </div>
        </div>
      </header>}
    </IdentityPhotoSlot>}
  </IdentityPhotoSlot>
}
