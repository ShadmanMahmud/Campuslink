import { MessageSquare, Building2, CalendarCheck, CalendarDays, GraduationCap, House, Megaphone, ShoppingBag, UsersRound } from 'lucide-react'

export const studentDestinations = [
  { to: '/', label: 'Home', mobileLabel: 'Home', icon: House },
  { to: '/marketplace', label: 'Marketplace', mobileLabel: 'Marketplace', icon: ShoppingBag },
  { to: '/clubs', label: 'Clubs & Societies', mobileLabel: 'Clubs', icon: UsersRound },
  { to: '/events', label: 'Campus Activity', mobileLabel: 'Activity', icon: CalendarDays },
  { to: '/academic-forums', label: 'Academic Forums', mobileLabel: 'Forums', icon: GraduationCap },
] as const

export const administratorDestinations = [
  { to: '/clubs/admin/clubs', label: 'Clubs', mobileLabel: 'Clubs', icon: GraduationCap },
  { to: '/clubs/admin/events/reviews', label: 'Event Reviews', mobileLabel: 'Reviews', icon: CalendarCheck },
  { to: '/clubs/admin/events', label: 'Events', mobileLabel: 'Events', icon: CalendarDays },
  { to: '/clubs/admin/event-venues', label: 'University Venues', mobileLabel: 'Venues', icon: Building2 },
  { to: '/clubs/admin/announcements', label: 'Announcements', mobileLabel: 'Notices', icon: Megaphone },
] as const

export const secondaryDestinations = [
  { to: '/messages', label: 'Messages', icon: MessageSquare },
] as const
