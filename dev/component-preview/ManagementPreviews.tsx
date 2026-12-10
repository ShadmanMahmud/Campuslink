import { Check, Image, MessageSquare, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { ActionButton, StatusBadge } from '../../src/ui/InteractionControls'
import { VisualAvatar } from '../../src/ui/VisualMedia'
import { useConfirmation } from '../../src/ui/useConfirmation'

export function ManagementSettingsPreview() {
  const [message, setMessage] = useState('')
  const [nominee, setNominee] = useState('')
  const { dialog, confirm } = useConfirmation()
  return <div className="management-section">
    <section className="management-section management-preview-panel">
      <div className="clubs-card-heading"><h3>Club appearance</h3><StatusBadge state="preview" tone="info">Preview only</StatusBadge></div>
      <div className="student-club-identity-row"><VisualAvatar name="Campus Hiking Club" /><span>Club logo fallback</span></div>
      <p><Image size={16} aria-hidden="true" /> Cover image settings depend on club photo infrastructure.</p>
    </section>
    <section className="management-section management-preview-panel">
      <div className="clubs-card-heading"><h3>Leadership transfer</h3><StatusBadge state="preview" tone="info">Preview only</StatusBadge></div>
      <p>Current nominations and acceptance are handled in the university workflow.</p>
      <label>Sample nominee <select value={nominee} onChange={event => setNominee(event.target.value)}>
        <option value="">Select a synthetic student</option><option>Amir Rahman</option><option>Maya Wong</option>
      </select></label>
      <div className="management-quick"><ActionButton disabled={!nominee} onClick={() => void confirm({
        title: 'Review sample nomination', confirmLabel: 'Confirm preview nomination',
        description: 'The sample nominee must accept before the transfer can be completed.',
      }, async () => setMessage('Sample nomination pending acceptance for ' + nominee + '.'))}>Review nomination</ActionButton></div>
      {message && <p role="status">{message}</p>}
      {dialog}
    </section>
  </div>
}

export function ManagementPostApprovalPreview() {
  const [decision, setDecision] = useState('')
  const { dialog, confirm } = useConfirmation()
  function review(action: string) {
    void confirm({ title: action + ' sample post?', description: 'This decision applies to the synthetic preview.', confirmLabel: action,
      destructive: action === 'Reject' }, async () => setDecision(action === 'Approve' ? 'Approved in this preview.' : 'Rejected in this preview.'))
  }
  return <section className="management-section management-preview-panel">
    <div className="clubs-card-heading"><h3>Pending post approvals</h3><StatusBadge state="preview" tone="info">Preview only</StatusBadge></div>
    <p><strong>Sunday volunteer briefing</strong> · Amir Rahman · Club-only audience</p>
    {decision ? <p role="status"><Check size={14} /> {decision}</p> :
      <div className="management-quick"><ActionButton onClick={() => review('Approve')}>Approve</ActionButton><ActionButton onClick={() => review('Reject')}>Reject</ActionButton></div>}
    {dialog}
  </section>
}

export function ManagementMessagesPreview() {
  return <section className="management-section management-preview-panel">
    <div className="clubs-card-heading"><h2>Messages</h2><StatusBadge state="preview" tone="info">Preview only</StatusBadge></div>
    <p>Review the Stage 9 examples for eligible club members, personal messages and official group moderation.</p>
    <div className="management-quick">
      <a href="/?view=messages&amp;surface=leader"><MessageSquare size={16} aria-hidden="true" />Eligible club contacts</a>
      <a href="/?view=messages&amp;surface=group">Official club group</a>
      <a href="/?view=messages&amp;surface=group-moderation"><ShieldCheck size={16} aria-hidden="true" />Group moderation</a>
    </div>
  </section>
}
