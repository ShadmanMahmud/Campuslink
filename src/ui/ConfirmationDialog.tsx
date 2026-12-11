import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ActionButton } from './InteractionControls'
import './confirmation.css'

export type ConfirmationOptions = { title: string; description: ReactNode; confirmLabel: string; destructive?: boolean; requiredReason?: string; optionalReason?: string }
export type ConfirmationRequest = ConfirmationOptions & { run: (reason?: string) => Promise<boolean | void>; resolve: (confirmed: boolean) => void; origin: HTMLElement | null; section: HTMLElement | null; main: HTMLElement | null }


export default function ConfirmationDialog({ request, finish }: { request: ConfirmationRequest; finish: (confirmed: boolean) => void }) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const reasonInput = useRef<HTMLTextAreaElement>(null)
  const processing = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState(false)
  const reasonLabel = request.requiredReason ?? request.optionalReason
  useEffect(() => { if (error && !busy) cancel.current?.focus() }, [error, busy])
  useEffect(() => {
    const node = dialog.current
    node?.showModal()
    cancel.current?.focus()
    return () => { node?.close() }
  }, [])
  function dismiss() { if (!processing.current) { dialog.current?.close(); finish(false) } }
  async function submit() {
    if (processing.current) return
    if (request.requiredReason && !reason.trim()) {
      setReasonError(true)
      reasonInput.current?.focus()
      return
    }
    processing.current = true; setBusy(true); setError('')
    try { const result = await request.run(reasonLabel ? reason.trim() : undefined); dialog.current?.close(); finish(result !== false) }
    catch { setError('The action could not be confirmed. Close this dialog and refresh before trying again.') }
    finally { processing.current = false; setBusy(false) }
  }
  return <dialog ref={dialog} className="cl-confirmation" aria-labelledby={id + '-title'} aria-describedby={id + '-description'} aria-modal="true" aria-busy={busy} onCancel={event => { event.preventDefault(); dismiss() }} onClick={event => { if (event.target === event.currentTarget) dismiss() }} onKeyDown={event => {
    if (event.key === 'Escape') { event.preventDefault(); dismiss() }
    if (event.key === 'Tab') {
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), textarea:not(:disabled), a[href]'))
      if (!controls.length) { event.preventDefault(); return }
      const first = controls[0], last = controls[controls.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
  }}><div className="cl-confirmation-content">
    <h2 id={id + '-title'}>{request.title}</h2>
    <div id={id + '-description'}>{request.description}</div>
    {reasonLabel && <div className="cl-field">
      <label htmlFor={id + '-reason'}>{reasonLabel}</label>
      <textarea ref={reasonInput} id={id + '-reason'} required={!!request.requiredReason} maxLength={2000} disabled={busy} value={reason}
        aria-invalid={reasonError || undefined} aria-describedby={reasonError ? id + '-reason-error' : undefined}
        onChange={event => { setReason(event.target.value); setReasonError(false) }} />
      {reasonError && <span className="cl-field-error" id={id + '-reason-error'} role="alert">Enter a reason to continue.</span>}
    </div>}
    {error && <p role="alert">{error}</p>}
    <div className="cl-confirmation-actions"><button ref={cancel} className="cl-button" type="button" disabled={busy} onClick={dismiss}>Cancel</button>
      <ActionButton className={request.destructive ? 'is-destructive' : 'is-primary'} variant={request.destructive ? 'destructive' : 'primary'} disabled={!!error} pending={busy} onClick={() => void submit()}>{request.confirmLabel}</ActionButton>
    </div>
  </div></dialog>
}
