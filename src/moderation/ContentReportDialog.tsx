import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { X } from 'lucide-react'
import { messagesRpc } from '../messaging/messagingApi'
import { ActionButton } from '../ui/InteractionControls'
import { IconButton } from '../ui/CompactControls'
import './reporting.css'

import { forumReasons,marketplaceReasons,reportError,type ReportKind,type ReportTarget } from './reportingModel'

const labels:Record<ReportKind,string> = {
  listing:'listing', conversation:'conversation', message:'message', question:'thread', reply:'reply',
}

export default function ContentReportDialog({target,close}:{target:ReportTarget;close:()=>void}) {
  const heading=useId()
  const dialog=useRef<HTMLDialogElement>(null)
  const reasonInput=useRef<HTMLSelectElement>(null)
  const [reason,setReason]=useState('')
  const [explanation,setExplanation]=useState('')
  const [selected,setSelected]=useState<string[]>([])
  const [busy,setBusy]=useState(false)
  const [done,setDone]=useState(false)
  const [error,setError]=useState('')
  const submitting=useRef(false)
  const reasons=target.kind==='question'||target.kind==='reply' ? forumReasons : marketplaceReasons

  useEffect(()=>{
    const modal=dialog.current
    const origin=document.activeElement
    modal?.showModal()
    reasonInput.current?.focus()
    return ()=>{modal?.close();if(origin instanceof HTMLElement && origin.isConnected) origin.focus()}
  },[])

  async function submit(event:FormEvent) {
    event.preventDefault()
    if (submitting.current) return
    submitting.current=true
    setBusy(true)
    setError('')
    try {
      await messagesRpc('submit_moderation_report',{
        p_kind:target.kind,p_scope:target.scope,p_item:target.item??null,p_revision:target.revision??null,
        p_reason:reason,p_explanation:explanation,p_support:selected,
      })
      setDone(true)
    } catch (failure) {setError(reportError(failure))}
    finally {submitting.current=false;setBusy(false)}
  }

  return <dialog ref={dialog} className="cl-confirmation report-dialog" aria-labelledby={heading} aria-busy={busy}
    onCancel={event=>{event.preventDefault();if(!busy) close()}}><div className="cl-confirmation-content">
    <header><h2 id={heading}>Report {labels[target.kind]}</h2><IconButton label="Close report" onClick={close} disabled={busy}><X size={17}/></IconButton></header>
    {done ? <><p role="status">Report submitted for review.</p><ActionButton onClick={close}>Close</ActionButton></> :
      <form onSubmit={event=>void submit(event)}>
        {target.excerpt && <blockquote>{target.excerpt.slice(0,320)}</blockquote>}
        <label className="cl-field">Reason<select ref={reasonInput} required value={reason} onChange={event=>setReason(event.target.value)}>
          <option value="">Choose a reason</option>{reasons.map(value=><option key={value}>{value}</option>)}
        </select></label>
        <label className="cl-field">Explanation{reason!=='Other' && ' (optional)'}<textarea value={explanation} required={reason==='Other'}
          rows={3} maxLength={2000} onChange={event=>setExplanation(event.target.value)}/></label>
        {Boolean(target.messages?.length) && <details><summary>Supporting messages (optional)</summary>
          <p>Select up to five messages from this conversation.</p>
          <div className="report-message-selection">{target.messages?.map(message=>{
            const key=message.id+':'+message.version
            return <label key={key}><input type="checkbox" checked={selected.includes(key)}
              disabled={busy||(!selected.includes(key)&&selected.length>=5)}
              onChange={event=>setSelected(event.target.checked?[...selected,key]:selected.filter(value=>value!==key))}/>
              <span><strong>{message.author}</strong> {message.body?.slice(0,160)}</span>
            </label>
          })}</div>
        </details>}
        {error && <p role="alert">{error}</p>}
        <div className="cl-confirmation-actions"><ActionButton onClick={close} disabled={busy}>Cancel</ActionButton>
          <ActionButton type="submit" variant="primary" pending={busy} disabled={!reason || (reason==='Other' && !explanation.trim())}>Submit report</ActionButton></div>
      </form>}
  </div></dialog>
}
