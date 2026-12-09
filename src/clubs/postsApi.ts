import { supabase } from '../lib/supabase'
export type Visibility = 'public' | 'club' | 'officers'
export type Post = {
  post_id: string; club_id: string; club_name: string; author_name: string; title: string; body: string
  visibility: Visibility; created_at: string; updated_at: string; is_edited: boolean; version: number
  like_count: number; comment_count: number; liked_by_me: boolean
}
export type Actions = { post_id: string; can_edit: boolean; can_delete: boolean; can_engage: boolean }
export type Comment = { comment_id: string; author_name: string; body: string; created_at: string }
export const pageSize = 10
export const audience = { public: 'Public', club: 'Club-only', officers: 'Officer-only' }
export type AuthoredPost = Pick<Post, 'post_id' | 'created_at'> & { title: string | null; visibility: Visibility | null }
export function authoredPostLabels(post: Pick<AuthoredPost, 'title' | 'visibility'>) {
  return {
    title: post.title?.trim() || 'Your previous club post',
    visibility: post.visibility ? audience[post.visibility] ?? 'Audience unavailable' : 'Audience unavailable',
  }
}
export function postError(error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  if (code === 'IMAGE_CLEANUP') return 'The post operation may have completed, but image cleanup could not be confirmed. Refresh and use Clean up uploads to retry.'
  if (code === '42501') return 'Your access has changed or this action is unavailable. Refresh before trying again.'
  if (code === 'PT409') return 'This post changed. Reload it before editing again.'
  if (code === 'PT422') return 'This action is not allowed. Posts with existing comments cannot be shared with a broader audience.'
  if (code === 'PGRST202' || code === '42883') return 'Post action controls are unavailable until the post action read migration is applied.'
  return 'Could not complete this request. Refresh and try again.'
}
export async function rpc<T>(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const query = supabase.rpc(name, args)
  const { data, error } = await (signal ? query.abortSignal(signal) : query)
  if (error) throw error
  return data as T
}
export type PostFilters = { search: string; oldest: boolean; author: string }
export type PostAuthor = { author_id: string; full_name: string; position_label: string }
export function loadPosts(clubId: string | undefined, page: number, signal: AbortSignal, filters: PostFilters = { search: '', oldest: false, author: '' }) {
  return rpc<Post[]>(clubId ? 'search_club_posts_feed' : 'get_public_club_posts', {
    ...(clubId ? { p_club_id: clubId, p_search: filters.search.trim(), p_oldest_first: filters.oldest, p_author_id: filters.author || null } : {}), p_limit: pageSize + 1, p_offset: page * pageSize,
  }, signal)
}
