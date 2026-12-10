import { MessageSquare, Building2, CalendarDays, GraduationCap, House, Megaphone, ShoppingBag, UsersRound, ShieldCheck, ScrollText, ContactRound } from 'lucide-react'

export const studentDestinations = [
  { to: '/', label: 'Home', mobileLabel: 'Home', icon: House },
  { to: '/marketplace', label: 'Marketplace', mobileLabel: 'Marketplace', icon: ShoppingBag },
  { to: '/clubs', label: 'Clubs & Societies', mobileLabel: 'Clubs', icon: UsersRound },
  { to: '/events', label: 'Campus Activity', mobileLabel: 'Activity', icon: CalendarDays },
  { to: '/academic-forums', label: 'Academic Forums', mobileLabel: 'Forums', icon: GraduationCap },
] as const

export const administratorDestinations = [
  { to: '/clubs/admin', label: 'Overview', icon: House },
  { to: '/clubs/admin/students', label: 'Students', icon: ContactRound, preview: true },
  { to: '/clubs/admin/clubs', label: 'Clubs & Societies', icon: UsersRound },
  { to: '/clubs/admin/events', label: 'Events', icon: CalendarDays },
  { to: '/clubs/admin/event-venues', label: 'Venues', icon: Building2 },
  { to: '/clubs/admin/marketplace', label: 'Marketplace', icon: ShoppingBag, preview: true },
  { to: '/clubs/admin/academic-forums', label: 'Academic Forums', icon: GraduationCap, preview: true },
  { to: '/clubs/admin/messages', label: 'Messages', icon: MessageSquare, preview: true },
  { to: '/clubs/admin/announcements', label: 'Moderation', icon: ShieldCheck },
  { to: '/clubs/admin/university-announcements', label: 'Announcements', icon: Megaphone, preview: true },
  { to: '/clubs/admin/audit', label: 'Audit Logs', icon: ScrollText, preview: true },
] as const

export const secondaryDestinations = [
  { to: '/messages', label: 'Messages', icon: MessageSquare },
] as const
