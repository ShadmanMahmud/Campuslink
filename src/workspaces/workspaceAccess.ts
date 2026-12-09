import { createContext, useContext } from 'react'
export const WorkspaceAccessContext = createContext<{ recheck: () => void; deny: () => void } | null>(null)
export const useWorkspaceAccess = () => useContext(WorkspaceAccessContext)
