import { useCallback, useId, useRef, useState, type ReactNode } from 'react'
import useAsyncLoad from '../lib/useAsyncLoad'
import usePhotoUrl from '../photos/usePhotoUrl'
import { ActionButton, ResultState, StatusBadge } from '../ui/InteractionControls'
import { CompactPages } from '../ui/CompactControls'
import { ManagementRecord } from '../ui/ManagementRecord'
import { useConfirmation } from '../ui/useConfirmation'
import { getProofStatus, readProofImage, readProofQueue, reviewProof, submitProof, type Receipt } from './paymentProofApi'
import { ClubDateTime } from './ClubComponents'
import useMembershipAction from './useMembershipAction'

export function ClubPaymentProofSubmission({ invitationId, accept, invitationRevision }: {
  invitationId: string; accept: ReactNode; invitationRevision: number
}) {
  const fileId = useId()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File>()
  const [revision, refresh] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback((signal: AbortSignal) => getProofStatus(invitationId, signal), [invitationId])
  const result = useAsyncLoad(load, 'Could not load payment proof status.', invitationRevision + revision)
  if (!result) return <ResultState kind="loading">Checking payment proof…</ResultState>
  if (result.error) return <ResultState kind="error" retry={() => refresh(value => value + 1)}>{result.error}</ResultState>
  if (!result.data) return null
  const { required, state, reason } = result.data
  if (!required) return accept
  if (state === 'accepted') return <><StatusBadge state="accepted" tone="success">Payment verified</StatusBadge>{accept}</>
  if (state === 'submitted') return <StatusBadge state="pending" tone="warning">Awaiting payment review</StatusBadge>
  return <form className="auth-form clubs-form club-payment-proof-form" onSubmit={event => {
    event.preventDefault()
    if (!file || busy) return
    setBusy(true)
    setError('')
    void submitProof(invitationId, file).then(() => {
      setFile(undefined)
      refresh(value => value + 1)
    }, failure => setError(failure instanceof Error ? failure.message : 'Could not submit payment proof.'))
      .finally(() => setBusy(false))
  }}>
    {state === 'rejected' && <p role="status">Payment proof declined. {reason}</p>}
    <div className="clubs-actions">
      <ActionButton aria-controls={fileId} disabled={busy} onClick={() => input.current?.click()}>Choose receipt</ActionButton>
      {file && <span>{file.name}</span>}
    </div>
    <input ref={input} id={fileId} type="file" hidden accept="image/jpeg,image/png" aria-label="Payment proof for the Club Leader"
      disabled={busy} onChange={event => setFile(event.target.files?.[0])} />
    <small>JPEG or PNG up to 2 MB. Cover unrelated transactions and account details before attaching.</small>
    {error && <p role="alert" className="auth-error">{error}</p>}
    <ActionButton type="submit" variant="primary" disabled={!file} pending={busy} pendingLabel="Submitting…">Submit payment proof</ActionButton>
  </form>
}

function ReceiptPreview({ receipt }: { receipt: Receipt }) {
  const [revision, refresh] = useState(0)
  const load = useCallback((signal: AbortSignal) => readProofImage(receipt.path, signal), [receipt.path])
  const result = useAsyncLoad(load, 'Could not open this receipt.', revision)
  const url = usePhotoUrl(result?.data)
  if (!result) return <ResultState kind="loading">Opening receipt…</ResultState>
  if (result.error) return <ResultState kind="error" retry={() => refresh(value => value + 1)}>{result.error}</ResultState>
  return url ? <img className="club-payment-receipt" src={url} alt="Submitted Club payment receipt" /> : null
}

export function ClubPaymentProofQueue({ clubId }: { clubId: string }) {
  const [page, setPage] = useState(0)
  const [selected, select] = useState<string>()
  const confirmation = useConfirmation()
  const action = useMembershipAction()
  const load = useCallback((signal: AbortSignal) => readProofQueue(clubId, page, signal), [clubId, page])
  const result = useAsyncLoad(load, 'Could not load payment proofs.', action.revision)
  return <section className="club-join-approvals club-payment-proof-queue" aria-label="Payment proof review">
    <h3>Payment proof review</h3>
    {confirmation.dialog}
    {action.feedback.error && <p role="alert" className="auth-error">{action.feedback.error}</p>}
    {action.feedback.notice && <p role="status">{action.feedback.notice}</p>}
    {!result && <ResultState kind="loading">Loading payment proofs…</ResultState>}
    {result?.error && <ResultState kind="error" retry={action.refresh}>{result.error}</ResultState>}
    {result?.data && <>
      {!result.data.length && <ResultState kind="empty">No payment proofs awaiting review.</ResultState>}
      {result.data.slice(0,20).map(row => <ManagementRecord key={row.proof_id}
        title={row.recipient_name ?? 'Student'} heading="h4"
        meta={<>{row.purpose === 'renew' ? 'Renewal' : 'New membership'} · RM {Number(row.fee_myr).toFixed(2)} · <ClubDateTime value={row.submitted_at} /></>}
        actions={<ActionButton aria-expanded={selected === row.proof_id} onClick={() => select(selected === row.proof_id ? undefined : row.proof_id)}>
          {selected === row.proof_id ? 'Close receipt' : 'Review receipt'}
        </ActionButton>}>
        {selected === row.proof_id && <>
          <ReceiptPreview receipt={row} />
          <div className="clubs-actions">
            <ActionButton variant="primary" disabled={action.busy} onClick={() => void confirmation.confirm({
              title: 'Verify Club payment?', description: 'Confirm that the external payment matches the invitation before approving.',
              confirmLabel: 'Verify payment',
            }, () => action.run(() => reviewProof(row,true), 'Payment verified.'))}>Verify payment</ActionButton>
            <ActionButton disabled={action.busy} onClick={() => void confirmation.confirm({
              title: 'Decline payment proof?', description: 'The student can submit another receipt while the invitation is pending.',
              requiredReason: 'Reason for declining', confirmLabel: 'Decline proof',
            }, reason => action.run(() => reviewProof(row,false,reason), 'Payment proof declined.'))}>Decline</ActionButton>
          </div>
        </>}
      </ManagementRecord>)}
      <CompactPages page={page} more={result.data.length > 20} busy={action.busy} change={setPage} />
    </>}
  </section>
}
