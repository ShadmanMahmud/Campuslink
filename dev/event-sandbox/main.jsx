import { createRoot } from 'react-dom/client'
import Sandbox from './Sandbox'

if (import.meta.env.DEV && import.meta.env.MODE === 'event-sandbox' && location.hostname === 'localhost') {
  createRoot(document.getElementById('root')).render(<Sandbox />)
}
