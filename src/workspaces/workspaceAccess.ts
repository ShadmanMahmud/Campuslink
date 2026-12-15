import { createContext, useContext } from 'react'
export const WorkspaceAccessContext = createContext<{ recheck: () => void; deny: () => void; superAdministrator?: boolean } | null>(null)
export const useWorkspaceAccess = () => useContext(WorkspaceAccessContext)
