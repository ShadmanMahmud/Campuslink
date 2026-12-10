import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, BadgeCheck, Check, Flag, ImagePlus, Pencil, Reply as ReplyIcon, Send, ShieldCheck, Trash2, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ContextMenu, type ContextAction } from '../../../src/ui/ContextMenu'
import { IconButton } from '../../../src/ui/CompactControls'
import { ActionButton, ResultState } from '../../../src/ui/InteractionControls'
import { VisualAvatar } from '../../../src/ui/VisualMedia'
import { Toast } from '../../../src/ui/Toast'
import { useConfirmation } from '../../../src/ui/useConfirmation'
import { MessageImage } from './MessageImage'
import { canHide, canSend, listing, person, placeholder, quoted, readThread, summary, type Command, type ImageKey, type Message, type State, type Thread } from './model'
import { Identity, ListingContext, MessageTime } from './presentation'
import { campusDay, imageLabel, sampleImages, threadIdentity, type Mutate } from './presentationData'

type SendCommand = Extract<Command, { type: 'send' }>
type Attempt = { command: SendCommand; status: 'sending' | 'failed'; error?: string }

function Quote({ state, message }: { state: State; message?: Message }) {
  return <blockquote className="msg-quote">
    {message ? <><strong>{person(state, message.author)?.name}</strong><span>{summary(message)}</span></> : <span>Original message unavailable.</span>}
  </blockquote>
}

function ReportDialog({ close, submit }: { close: () => void; submit: (reason: string, explanation: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const select = useRef<HTMLSelectElement>(null)
  const [reason, setReason] = useState('')
  const [explanation, setExplanation] = useState('')
  const [error, setError] = useState('')
  useEffect(() => { dialog.current?.showModal(); select.current?.focus() }, [])
  function report(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!reason) { setError('Choose a report reason.'); select.current?.focus(); return }
    try { submit(reason, explanation) }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not submit the report.') }
  }

  return <dialog ref={dialog} className="cl-confirmation msg-report-dialog" aria-labelledby="msg-report-title"
    onCancel={event => { event.preventDefault(); close() }}>
    <form className="cl-confirmation-content" onSubmit={report} noValidate>
      <h2 id="msg-report-title">Report Message</h2>
      <p>University Administration will review the selected message and your report.</p>
      <label className="cl-field">Report reason
        <select ref={select} required aria-invalid={!!error && !reason} value={reason} onChange={event => { setReason(event.target.value); setError('') }}>
          <option value="">Select a reason</option><option>Harassment</option><option>Unwanted contact</option><option>Scam or impersonation</option><option>Other harmful content</option>
        </select>
      </label>
      <label className="cl-field">Supporting explanation (optional)
        <textarea maxLength={2000} value={explanation} onChange={event => setExplanation(event.target.value)} />
      </label>
      {error && <p className="msg-error" role="alert">{error}</p>}
      <div className="cl-confirmation-actions"><ActionButton onClick={close}>Cancel</ActionButton><ActionButton type="submit" variant="primary">Submit report</ActionButton></div>
    </form>
  </dialog>
}

export function MessageRows({ state, actor, messages, group, getActions }: {
  state: State; actor: string; messages: Message[]; group: boolean
  getActions?: (message: Message) => ContextAction[]
}) {
  return <div className="msg-rows" aria-label="Messages">
    {messages.map((message, index) => {
      const own = message.author === actor
      const author = person(state, message.author)
      const removed = placeholder(message)
      const previous = messages[index - 1]
      return <Fragment key={message.id}>
        {(!previous || campusDay(previous.at) !== campusDay(message.at)) &&
          <div className="msg-day"><MessageTime date={message.at} day /></div>}
        <article className="msg-row" data-message={message.id} data-own={own || undefined}>
          {!own && <VisualAvatar name={author?.name} />}
          <div className="msg-row-content">
            {!own && <div className="msg-author">{author?.name}
              {author?.role === 'administrator' && <BadgeCheck size={14} aria-label="Official administrator" />}
              {group && message.role && message.role !== 'Member' && <span>{message.role}</span>}
            </div>}
            <div className="msg-bubble-line">
              <div className="msg-bubble" data-removed={!!removed || undefined}>
                {removed || <>
                  {message.replyTo && <Quote state={state} message={quoted(messages, message.replyTo)} />}
                  {message.body && <p>{message.body}</p>}
                  {message.image && <MessageImage image={message.image} />}
                </>}
              </div>
              {!removed && getActions && <ContextMenu label={'Actions for message from ' + (own ? 'you' : author?.name)} actions={getActions(message)} />}
            </div>
            <div className="msg-time"><MessageTime date={message.at} />{message.edited && !removed && <span>Edited</span>}
              {own && !removed && <span className="msg-sent"><Check size={12} aria-hidden="true" />Sent</span>}
            </div>
          </div>
        </article>
      </Fragment>
    })}
  </div>
}

export function Conversation({ state, actor, thread, home, mutate, failFirst }: {
  state: State; actor: string; thread: Thread; home: string; mutate: Mutate; failFirst: boolean
}) {
  const [body, setBody] = useState('')
  const [image, setImage] = useState<ImageKey>()
  const [picker, setPicker] = useState(false)
  const [replyTo, setReplyTo] = useState<string>()
  const [editing, setEditing] = useState<string>()
  const [reporting, setReporting] = useState<string>()
  const reportOrigin = useRef<HTMLElement | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState<Attempt>()
  const failedOnce = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const input = useRef<HTMLTextAreaElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const { confirm, dialog } = useConfirmation()
  const messages = readThread(state, actor, thread)
  const identity = threadIdentity(state, actor, thread)
  const writable = canSend(state, actor, thread)
  const original = quoted(messages, replyTo)
  const context = thread.scope.kind === 'marketplace' ? listing(state, thread.scope.listing) : undefined

  useEffect(() => () => clearTimeout(timer.current), [])
  const attemptStatus = attempt?.status
  useEffect(() => {
    if (attemptStatus) scroller.current?.scrollTo(0, scroller.current.scrollHeight)
  }, [attemptStatus])
  function clearDraft() {
    setBody(''); setImage(undefined); setReplyTo(undefined); setEditing(undefined); setError(''); setPicker(false)
  }

  function send(command: SendCommand) {
    setAttempt({ command, status: 'sending' })
    timer.current = setTimeout(() => {
      if (failFirst && !failedOnce.current) {
        failedOnce.current = true
        setAttempt({ command, status: 'failed', error: 'Could not send. Try again.' })
        return
      }
      try {
        mutate(command)
        setAttempt(undefined)
        setNotice('Message sent.')
        requestAnimationFrame(() => scroller.current?.scrollTo(0, scroller.current.scrollHeight))
      } catch (failure) {
        setAttempt({ command, status: 'failed', error: failure instanceof Error ? failure.message : 'Could not send.' })
      }
    }, 600)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!writable || attempt) return
    if (!body.trim() && !image && !editing) { setError('Enter a message or choose an image.'); input.current?.focus(); return }
    if (editing) {
      try { mutate({ type: 'edit', thread: thread.id, id: editing, body }); clearDraft(); setNotice('Message edited.') }
      catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not edit the message.') }
    } else {
      send({ type: 'send', thread: thread.id, id: crypto.randomUUID(), body, image, replyTo })
      clearDraft()
    }
  }

  function actions(message: Message) {
    const items: ContextAction[] = []
    if (writable && !attempt) {
      items.push({ label: 'Reply', icon: <ReplyIcon />, run: () => {
        if (editing) clearDraft()
        setReplyTo(message.id); input.current?.focus()
      } })
      if (message.author === actor) {
        items.push({ label: 'Edit message', icon: <Pencil />, run: () => { clearDraft(); setEditing(message.id); setBody(message.body); input.current?.focus() } })
        items.push({ label: 'Delete message', icon: <Trash2 />, destructive: true, run: () => void confirm({
          title: 'Delete this message?', description: 'Everyone in the conversation will see a deleted message placeholder.',
          confirmLabel: 'Delete message', destructive: true,
        }, async () => { mutate({ type: 'delete', thread: thread.id, id: message.id }); if (editing === message.id) clearDraft() }) })
      }
    }
    if (canHide(state, actor, thread) && message.author !== actor) items.push({
      label: 'Hide message', icon: <ShieldCheck />, destructive: true, run: () => void confirm({
        title: 'Hide this group message?', description: 'The group will see a moderation placeholder. The action is recorded.',
        confirmLabel: 'Hide message', requiredReason: 'Moderation reason', destructive: true,
      }, async reason => { mutate({ type: 'hide', thread: thread.id, id: message.id, reason: reason ?? '' }); setNotice('Message hidden.') }),
    })
    if (thread.scope.kind !== 'group' && person(state, actor)?.role === 'student' && message.author !== actor) items.push({
      label: 'Report Message', icon: <Flag />, run: () => {
        reportOrigin.current = document.activeElement as HTMLElement | null
        setReporting(message.id)
      },
    })
    return items
  }

  function dismissReport() {
    setReporting(undefined)
    requestAnimationFrame(() => reportOrigin.current?.focus())
  }

  return <section className="msg-conversation" aria-label="Conversation">
    <header className="msg-thread-header">
      <Link className="msg-back" to={home} aria-label="Back to inbox"><ArrowLeft size={19} aria-hidden="true" /></Link>
      <Identity {...identity} heading />
    </header>
    {context && <ListingContext listing={context} compact />}
    <div className="msg-scroll" ref={scroller}>
      {messages.length ? <MessageRows state={state} actor={actor} messages={messages} group={thread.scope.kind === 'group'} getActions={actions} /> :
        <ResultState kind="empty">No messages yet.</ResultState>}
      {attempt && <div className="msg-attempt" data-pending={attempt.status}>
        <div className="msg-bubble">{attempt.command.body && <p>{attempt.command.body}</p>}{attempt.command.image && <MessageImage image={attempt.command.image} />}</div>
        <div role={attempt.status === 'failed' ? 'alert' : 'status'}>{attempt.status === 'sending' ? 'Sending…' : attempt.error}</div>
        {attempt.status === 'failed' && <div className="msg-actions">
          {writable && <ActionButton onClick={() => send(attempt.command)}>Retry</ActionButton>}
          <ActionButton variant="ghost" onClick={() => setAttempt(undefined)}>Discard</ActionButton>
        </div>}
      </div>}
    </div>
    {!writable ? <p className="msg-readonly" role="status">Read-only conversation. Your current club relationship no longer allows new messages.</p> :
      <form className="msg-composer" onSubmit={submit}>
        {editing && <div className="msg-composer-context"><strong>Editing message</strong><IconButton label="Cancel editing" onClick={clearDraft}><X /></IconButton></div>}
        {replyTo && <div className="msg-composer-context"><Quote state={state} message={original} /><IconButton label="Cancel quoted reply" onClick={() => setReplyTo(undefined)}><X /></IconButton></div>}
        {image && <div className="msg-attachment-preview"><MessageImage image={image} /><span>{imageLabel(image)}</span><IconButton label="Remove attachment" onClick={() => setImage(undefined)}><X /></IconButton></div>}
        {picker && <div className="msg-samples" role="group" aria-label="Synthetic image samples">
          {sampleImages.map(sample => <button type="button" key={sample} onClick={() => { setImage(sample); setPicker(false); input.current?.focus() }}><MessageImage image={sample} decorative />{imageLabel(sample)}</button>)}
        </div>}
        {error && <span className="msg-error" role="alert">{error}</span>}
        <div className="msg-composer-row">
          {!editing && <IconButton label="Attach a sample image" aria-expanded={picker} disabled={!!attempt} onClick={() => setPicker(!picker)}><ImagePlus /></IconButton>}
          <textarea ref={input} aria-label={editing ? 'Edit message text' : 'Message text'} rows={1} maxLength={2000} value={body} disabled={!!attempt}
            placeholder="Write a message" onChange={event => { setBody(event.target.value); setError('') }} />
          <IconButton className="msg-send" label={editing ? 'Save edit' : 'Send message'} type="submit" disabled={!!attempt}>{editing ? <Check /> : <Send />}</IconButton>
        </div>
      </form>}
    <Toast message={notice} dismiss={() => setNotice('')} />
    {reporting && <ReportDialog close={dismissReport} submit={(reason, explanation) => {
      mutate({ type: 'report', thread: thread.id, id: reporting, reason, explanation })
      dismissReport(); setNotice('Report submitted to University Administration.')
    }} />}
    {dialog}
  </section>
}
