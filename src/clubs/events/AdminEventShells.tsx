import EventShell from './EventShell'

// Mounted only inside Clubs.tsx's existing verified administrator gate.
export default function AdminEventShells({ title, description }: { title: string; description: string }) {
  return <EventShell title={title} description={description} administrator />
}
