import { useNavigate } from 'react-router-dom'
import PostOptions from './PostOptions'
export default function AuthoredPostActions({ clubId, postId, canEdit, busy, remove }: {
  clubId: string; postId: string; canEdit: boolean; busy: boolean; remove: () => void
}) {
  const navigate = useNavigate()
  return <PostOptions canEdit={canEdit} canDelete busy={busy} edit={() => navigate(`/clubs/${clubId}/posts/${postId}`, { state: { editPost: true } })} remove={remove} />
}
