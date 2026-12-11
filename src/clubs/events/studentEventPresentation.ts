import type { EventDetails } from './eventTypes'

const dateTime = new Intl.DateTimeFormat('en-MY', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kuala_Lumpur' })
const time = new Intl.DateTimeFormat('en-MY', { timeStyle: 'short', timeZone: 'Asia/Kuala_Lumpur' })
const day = new Intl.DateTimeFormat('en-CA', { dateStyle: 'short', timeZone: 'Asia/Kuala_Lumpur' })

export const malaysiaDate = (value: string) => dateTime.format(new Date(value))
export const malaysiaRangeEnd = (start: string, end: string) => {
  const from = new Date(start), to = new Date(end)
  return day.format(from) === day.format(to) ? time.format(to) : dateTime.format(to)
}
export const eventFee = (fee: number) => fee === 0 ? 'Free' : new Intl.NumberFormat('en-MY', { style: 'currency', currency: 'MYR' }).format(fee)
export const eventPageSize = 10
export const eventPage = (page: number) => ({ limit: eventPageSize + 1, offset: page * eventPageSize })
export const eventLink = (event: Pick<EventDetails, 'club_id' | 'event_id'>) => `/clubs/${event.club_id}/events/${event.event_id}`
export const statusLabels = { active: 'Upcoming', frozen: 'Frozen', started: 'Ongoing', completed: 'Completed', cancelled: 'Cancelled' }
export const audienceLabels = { public: 'Verified Taylor’s students', club: 'Club members', officers: 'Club Officers and Leader' }
