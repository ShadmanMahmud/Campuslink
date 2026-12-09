export type WorkspaceMode = 'student' | 'administrator'
const key = (userId: string) => `campuslink.workspace.v1.${userId}`
export function readWorkspacePreference(userId: string): WorkspaceMode {
  try { return userId && window.localStorage.getItem(key(userId)) === 'administrator' ? 'administrator' : 'student' } catch { return 'student' }
}
export function saveWorkspacePreference(userId: string, mode: WorkspaceMode) {
  if (userId) { try { window.localStorage.setItem(key(userId), mode) } catch { /* Storage is optional, never authorization. */ } }
}
export function clearWorkspacePreference(userId: string) {
  if (userId) { try { window.localStorage.removeItem(key(userId)) } catch { /* Private browsing/storage restrictions must not block logout. */ } }
}
export function workspacePathname(path: string) {
  // Match React Router's case-insensitive, decoded route handling as well as
  // canonical links. Alternate URL spellings must not select a student layout.
  try { return decodeURIComponent(path).replace(/\/+$/, '').toLowerCase() } catch { return path.replace(/\/+$/, '').toLowerCase() }
}
export const isAdministratorPath = (path: string) => /^\/clubs\/admin(?:\/|$)/.test(workspacePathname(path))
