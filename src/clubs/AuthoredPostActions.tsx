import { useNavigate } from 'react-router-dom'
import PostOptions from './PostOptions'
export default function AuthoredPostActions({ clubId, postId, canEdit, busy, remove, management = false }: {
  clubId: string; postId: string; canEdit: boolean; busy: boolean; remove: () => void; management?: boolean
}) {
  const navigate = useNavigate()
  return <PostOptions canEdit={canEdit} canDelete busy={busy} edit={() => navigate('/clubs/' + clubId + (management ? '/manage/posts/' : '/posts/') + postId, { state: { editPost: true } })} remove={remove} />
}
