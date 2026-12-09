import type { EventDetails } from './eventTypes'

export const malaysiaDate = (value: string) => new Intl.DateTimeFormat('en-MY', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kuala_Lumpur' }).format(new Date(value))
export const eventFee = (fee: number) => fee === 0 ? 'Free' : new Intl.NumberFormat('en-MY', { style: 'currency', currency: 'MYR' }).format(fee)
export const eventPageSize = 10
export const eventPage = (page: number) => ({ limit: eventPageSize + 1, offset: page * eventPageSize })
export const eventLink = (event: Pick<EventDetails, 'club_id' | 'event_id'>) => `/clubs/${event.club_id}/events/${event.event_id}`
export const statusLabels = { active: 'Upcoming', frozen: 'Frozen', started: 'Ongoing', completed: 'Completed', cancelled: 'Cancelled' }
export const audienceLabels = { public: 'Verified Taylor’s students', club: 'Club members', officers: 'Club Officers and Leader' }
