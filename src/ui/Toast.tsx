import { Check, CircleAlert, Info, TriangleAlert, X } from 'lucide-react'
import { IconButton } from './CompactControls'
import './toast.css'

const icons = { success: Check, error: CircleAlert, info: Info, warning: TriangleAlert }

export function Toast({ message, tone = 'success', dismiss }: { message: string; tone?: keyof typeof icons; dismiss: () => void }) {
  if (!message) return null
  const Icon = icons[tone]
  return <div className="cl-toast" data-tone={tone}>
    <p role={tone === 'error' || tone === 'warning' ? 'alert' : 'status'}><Icon size={18} aria-hidden="true" />{message}</p>
    <IconButton label="Dismiss notification" onClick={dismiss}><X size={16} aria-hidden="true" /></IconButton>
  </div>
}
