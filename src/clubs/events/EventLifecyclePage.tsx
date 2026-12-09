import EventManagementPage from './EventManagementPage'
import {AdminEventManagementRoute} from './AdminEventInspection'

export default function EventLifecyclePage({ userId, administrator = false }: { userId: string; administrator?: boolean }) {
  return administrator ? <AdminEventManagementRoute userId={userId} /> : <EventManagementPage userId={userId} legacy />
}
