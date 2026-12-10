import { createContext, useContext, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Archive as ArchiveIcon, ArrowLeft, ArrowUpRight, BookOpen, CornerDownRight, GraduationCap, MessageCircle, PenLine, Plus, ShieldCheck } from 'lucide-react'
import { Link, NavLink, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { CompactSearch, CompactToolbar } from '../../src/ui/CompactControls'
import { ContextMenu } from '../../src/ui/ContextMenu'
import { ActionButton, ResultState, StatusBadge, TabNavigation } from '../../src/ui/InteractionControls'
import { VisualAvatar } from '../../src/ui/VisualMedia'
import { useConfirmation } from '../../src/ui/useConfirmation'
import AccountMenu from '../../src/workspaces/AccountMenu'
import { studentDestinations } from '../../src/workspaces/workspaceNavigation'
import { adminForumPath, forumAdmin, forumPath, forumQuestions, forumStudent } from './forumFixture'
import { normalizeDraft, normalizeModuleCode, questionFields, questionMatches, threadOrder, updateForum, type Author, type Draft, type ForumCommand, type Question, type Reply } from './forumModel'
import './forums-preview.css'

const dateFormat = new Intl.DateTimeFormat('en-MY', { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'short', year: 'numeric' })
const archiveDateFormat = new Intl.DateTimeFormat('en-MY', { timeZone: 'Asia/Kuala_Lumpur', dateStyle: 'medium', timeStyle: 'short' })
const questionPath = (id: string, base = forumPath) => base + '/question/' + id
const modulePath = (code: string, base: string) => base + '?' + new URLSearchParams({ module: code })
const AdministratorForumPath = createContext(adminForumPath)
type FeedState = 'ready' | 'empty' | 'loading' | 'error'
type Mutate = (command: ForumCommand) => void

function DateStamp({ date, time = false }: { date: string; time?: boolean }) {
  return <time dateTime={date}>{(time ? archiveDateFormat : dateFormat).format(new Date(date))}</time>
}

function Identity({ author, date, programme = false, showTime = false, edited }: { author: Author; date: string; programme?: boolean; showTime?: boolean; edited?: string }) {
  return <div className="forum-identity">
    <VisualAvatar name={author.name} />
    <div><strong>{author.name}</strong>{programme && <span className="forum-programme">{author.programme}</span>}</div>
    <DateStamp date={date} time={programme || showTime} />
    {edited && <span title={'Edited ' + archiveDateFormat.format(new Date(edited))}>Edited</span>}
  </div>
}

function ModuleLabel({ question, href }: { question: Question; href: string }) {
  return <div className="forum-card-top">
    <Link className="forum-module-code" to={href} aria-label={'Filter questions by ' + question.moduleCode}>{question.moduleCode}</Link>
    <span className="forum-module-name">{question.moduleName}</span>
    {question.archive && <StatusBadge className="forum-archived-badge" state="archived">Archived</StatusBadge>}
  </div>
}

function ForumIllustration() {
  return <svg className="forum-art" viewBox="0 0 380 176" aria-hidden="true" focusable="false">
    <circle cx="266" cy="92" r="119" fill="currentColor" opacity=".07" />
    <circle cx="266" cy="92" r="81" fill="none" stroke="currentColor" opacity=".3" />
    <path d="M98 132h271M144 62h190M237 16v144" fill="none" stroke="currentColor" opacity=".23" />
    <path d="M155 48c30-5 56 1 82 17 27-16 53-22 83-17v70c-30-5-56 1-83 17-26-16-52-22-82-17z" fill="var(--cl-editorial-media-surface)" stroke="currentColor" strokeWidth="1.5" />
    <path d="M237 65v70m-69-71c20-2 38 1 54 9m-54 3c20-2 38 1 54 9m-54 3c20-2 38 1 54 9m31-24c16-8 34-11 54-9m-54 21c16-8 34-11 54-9m-54 21c16-8 34-11 54-9M344 28v20m-10-10h20M121 102v12m-6-6h12" fill="none" stroke="currentColor" strokeWidth="1.4" />
  </svg>
}

function ForumNav() {
  return <TabNavigation className="forum-tabs" aria-label="Academic Forums">
    <NavLink end to={forumPath}>Browse questions</NavLink><NavLink to={forumPath + '/activity'}>My activity</NavLink>
  </TabNavigation>
}

function BackToForum({ admin = false }: { admin?: boolean }) {
  const adminPath = useContext(AdministratorForumPath)
  return <Link className="forum-back" to={admin ? adminPath : forumPath}><ArrowLeft size={16} aria-hidden="true" />All questions</Link>
}

function QuestionCard({ question, base, moduleHref }: { question: Question; base: string; moduleHref?: string }) {
  return <article className="forum-card">
    <ModuleLabel question={question} href={moduleHref ?? modulePath(question.moduleCode, base)} />
    <h3><Link to={questionPath(question.id, base)}>{question.title}<ArrowUpRight size={16} aria-hidden="true" /></Link></h3>
    <p className="forum-excerpt">{question.body.split('\n')[0]}</p>
    <footer className="forum-card-footer">
      <Identity author={question.author} date={question.date} />
      <span className="forum-count"><MessageCircle size={15} aria-hidden="true" />{question.replies.length} {question.replies.length === 1 ? 'reply' : 'replies'}</span>
    </footer>
  </article>
}

function Discovery({ questions, state, retry, admin = false }: { questions: Question[]; state: FeedState; retry: () => void; admin?: boolean }) {
  const [params, setParams] = useSearchParams()
  const [sort, setSort] = useState('latest')
  const adminPath = useContext(AdministratorForumPath)
  const base = admin ? adminPath : forumPath
  const code = normalizeModuleCode(params.get('module') ?? '')
  const name = params.get('course') ?? ''
  const query = params.get('q') ?? ''
  const status = params.get('status') ?? ''
  const codes = [...new Set(questions.map(question => question.moduleCode))].sort()
  const names = [...new Set(questions.map(question => question.moduleName))].sort()
  const visible = questions.filter(question =>
    (!status || (status === 'archived') === Boolean(question.archive)) && questionMatches(question, query, code, name),
  ).sort((left, right) => (sort === 'replies' ? right.replies.length - left.replies.length : 0) || Date.parse(right.date) - Date.parse(left.date))

  function filter(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    return next
  }

  function moduleHref(module: string) {
    const next = filter('module', module)
    next.delete('course')
    return base + '?' + next
  }

  return <>
    {admin ? <header className="forum-admin-header">
      <span className="forum-admin-mark"><ShieldCheck size={21} aria-hidden="true" /></span>
      <div className="forum-page-heading"><h1 tabIndex={-1}>Academic Forum Management</h1><p>Review questions, reply threads and archive records.</p></div>
    </header> : <>
      <header className="forum-banner cl-editorial-header"><div className="forum-banner-copy">
        <BookOpen size={20} aria-hidden="true" /><h1 tabIndex={-1}>Academic Forums</h1>
        <p>Coursework discussions for verified Taylor’s students.</p>
      </div><ForumIllustration /></header>
      <ForumNav />
    </>}
    <section className="forum-feed" aria-labelledby="forum-feed-heading">
      <div className="forum-section-head">
        <h2 id="forum-feed-heading">Questions</h2>
        {!admin && <Link className="forum-primary" to={forumPath + '/new'}><Plus size={16} aria-hidden="true" />Ask Question</Link>}
      </div>
      <CompactToolbar className="forum-toolbar" aria-label="Filter questions">
        <CompactSearch label="Search questions" value={query} change={value => setParams(filter('q', value), { replace: true })} />
        <select aria-label="Filter by module code" value={code} onChange={event => setParams(filter('module', event.target.value))}>
          <option value="">All modules</option>
          {code && !codes.includes(code) && <option value={code}>{code}</option>}
          {codes.map(module => <option key={module}>{module}</option>)}
        </select>
        <select aria-label="Filter by course name" value={name} onChange={event => setParams(filter('course', event.target.value))}>
          <option value="">All courses</option>
          {name && !names.includes(name) && <option value={name}>{name}</option>}
          {names.map(course => <option key={course}>{course}</option>)}
        </select>
        <select aria-label="Question status" value={status} onChange={event => setParams(filter('status', event.target.value))}>
          <option value="">All statuses</option><option value="active">Active</option><option value="archived">Archived</option>
        </select>
        <select aria-label="Sort questions" value={sort} onChange={event => setSort(event.target.value)}>
          <option value="latest">Latest</option><option value="replies">Most replies</option>
        </select>
      </CompactToolbar>
      {state === 'loading' ? <ResultState kind="loading">Loading questions…</ResultState> :
        state === 'error' ? <ResultState kind="error" retry={retry}>Couldn’t load questions. Try again.</ResultState> :
          !visible.length ? <ResultState kind="empty">{!questions.length ? 'No questions yet.' :
            <>No questions match these filters. <button className="forum-inline" onClick={() => setParams({})}>Clear filters</button></>}</ResultState> :
            <div className="forum-list">{visible.map(question => <QuestionCard key={question.id} question={question}
              base={base} moduleHref={moduleHref(question.moduleCode)} />)}</div>}
    </section>
  </>
}

function ReplyComposer({ parent, edit, save, cancel }: { parent?: Reply; edit?: Reply; save: (body: string) => void; cancel?: () => void }) {
  const id = useId()
  const [body, setBody] = useState(edit?.body ?? '')
  const [error, setError] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const contextual = Boolean(parent || edit)
  useEffect(() => { if (contextual) input.current?.focus() }, [contextual])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!body.trim()) { setError('Enter a reply before saving.'); input.current?.focus(); return }
    try {
      save(body)
      setBody('')
      setError('')
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Couldn’t save the reply.') }
  }

  const label = edit ? 'Edit reply' : parent ? 'Reply to ' + parent.author.name : 'Reply to question'
  return <form className={'forum-form forum-composer' + (contextual ? ' forum-composer-context' : '')} onSubmit={submit} noValidate>
    <h3>{label}</h3>
    {parent && <p className="forum-excerpt">{parent.body}</p>}
    <label className="activity-sr-only" htmlFor={id}>{label}</label>
    <textarea ref={input} id={id} rows={3} maxLength={2000} required aria-invalid={Boolean(error) || undefined}
      aria-describedby={error ? id + '-error' : undefined} placeholder="Write a reply"
      value={body} onChange={event => { setBody(event.target.value); setError('') }} />
    {error && <p id={id + '-error'} className="forum-error" role="alert">{error}</p>}
    <div className="forum-form-actions">
      <ActionButton type="submit" variant="primary">{edit ? 'Save reply' : 'Post reply'}</ActionButton>
      {cancel && <ActionButton variant="ghost" onClick={cancel}>Cancel</ActionButton>}
    </div>
  </form>
}

function QuestionDetails({ questions, mutate, admin = false }: { questions: Question[]; mutate: Mutate; admin?: boolean }) {
  const { id } = useParams()
  const { hash, state } = useLocation()
  const question = questions.find(item => item.id === id)
  const [composer, setComposer] = useState<{ id: string; edit: boolean }>()
  const [notice, setNotice] = useState('')
  const { confirm, dialog } = useConfirmation()
  const adminPath = useContext(AdministratorForumPath)
  const base = admin ? adminPath : forumPath

  useEffect(() => {
    if (!hash) return
    const reply = document.getElementById(hash.slice(1))
    reply?.focus({ preventScroll: true })
    reply?.scrollIntoView({ block: 'nearest' })
  }, [hash])

  if (!question) return <><BackToForum admin={admin} /><h1 tabIndex={-1}>Question unavailable</h1><ResultState kind="empty">This question isn’t in the preview.</ResultState></>
  const current = question
  const archived = current.archive
  const canContribute = !admin && !archived

  function closeComposer(replyId: string) {
    setComposer(undefined)
    document.getElementById(replyId)?.focus({ preventScroll: true })
  }

  function postReply(parentId: string | null, body: string) {
    mutate({ type: 'post-reply', id: current.id, parentId, replyId: crypto.randomUUID(), body })
    setNotice('Reply posted in this preview.')
    if (parentId) closeComposer(parentId)
  }

  function archiveQuestion() {
    void confirm({
      title: 'Archive this question?',
      description: 'The question and existing replies will remain discoverable and read-only.',
      requiredReason: 'Archive reason',
      confirmLabel: 'Archive question', destructive: true,
    }, async reason => {
      mutate({ type: 'archive', id: current.id, reason: reason ?? '' })
      setNotice('Question archived.')
    })
  }

  return <div className="forum-reading">
    <BackToForum admin={admin} />
    <article className="forum-thread">
      <div className="forum-thread-top">
        <ModuleLabel question={current} href={modulePath(current.moduleCode, base)} />
        {!archived && (admin ? <ContextMenu label="Moderation actions" actions={[
          { label: 'Archive question', icon: <ArchiveIcon size={16} aria-hidden="true" />, run: archiveQuestion },
        ]} /> : current.author.id === forumStudent.id && <ContextMenu label="Question actions" actions={[
          { label: 'Edit question', icon: <PenLine size={16} aria-hidden="true" />, to: questionPath(current.id) + '/edit' },
        ]} />)}
      </div>
      <h1 tabIndex={-1}>{current.title}</h1>
      <Identity author={current.author} date={current.date} programme edited={current.editedAt} />
      <p className="forum-thread-body">{current.body}</p>
    </article>
    {archived && <section className="forum-archive" aria-label="Archived discussion">
      <div><ArchiveIcon size={18} aria-hidden="true" /><strong>This discussion is archived and read-only.</strong></div>
      {admin && <dl>
        <div><dt>Archive reason</dt><dd>{archived.reason}</dd></div>
        <div><dt>Archived by</dt><dd>{archived.administrator.name}</dd></div>
        <div><dt>Archived on (Malaysia time)</dt><dd><DateStamp date={archived.date} time /></dd></div>
      </dl>}
    </section>}
    <div className="forum-thread-notice" role="status">{notice || (state === 'created' ? 'Question published in this preview.' : state === 'edited' ? 'Question updated in this preview.' : '')}</div>
    <section className="forum-replies" aria-labelledby="forum-replies-heading">
      <h2 id="forum-replies-heading">Replies <span>{current.replies.length}</span></h2>
      {!current.replies.length && <ResultState kind="empty">No replies yet.</ResultState>}
      {threadOrder(current).map(({ reply, depth, parent }) => {
        const replyOpen = canContribute && composer?.id === reply.id
        return <article id={reply.id} tabIndex={-1} key={reply.id} className="forum-reply"
          data-depth={Math.min(depth, 3)} data-highlight={hash === '#' + reply.id || undefined}>
          {parent && <Link className="forum-reply-parent" to={{ hash: '#' + parent.id }}><CornerDownRight size={14} aria-hidden="true" />In reply to {parent.author.name}</Link>}
          <div className="forum-thread-top">
            <Identity author={reply.author} date={reply.date} showTime edited={reply.editedAt} />
            {canContribute && reply.author.id === forumStudent.id && <ContextMenu label={'Actions for reply from ' + reply.author.name}
              actions={[{ label: 'Edit reply', icon: <PenLine size={16} aria-hidden="true" />, run: () => setComposer({ id: reply.id, edit: true }) }]} />}
          </div>
          <p>{reply.body}</p>
          {canContribute && !replyOpen && <ActionButton className="forum-reply-action" variant="ghost" onClick={() => setComposer({ id: reply.id, edit: false })}>Reply</ActionButton>}
          {replyOpen && <ReplyComposer key={String(composer.edit)} parent={composer.edit ? undefined : reply} edit={composer.edit ? reply : undefined}
            cancel={() => closeComposer(reply.id)} save={body => {
              if (!composer.edit) { postReply(reply.id, body); return }
              mutate({ type: 'edit-reply', id: current.id, replyId: reply.id, body })
              setNotice('Reply updated in this preview.')
              closeComposer(reply.id)
            }} />}
        </article>
      })}
    </section>
    {canContribute && <ReplyComposer save={body => postReply(null, body)} />}
    {dialog}
  </div>
}

function QuestionEditor({ questions, mutate, editing = false, failFirst = false }: { questions: Question[]; mutate: Mutate; editing?: boolean; failFirst?: boolean }) {
  const { id } = useParams()
  const question = editing ? questions.find(item => item.id === id) : undefined
  if (editing && (!question || question.archive || question.author.id !== forumStudent.id)) {
    return <><BackToForum /><h1 tabIndex={-1}>Editing unavailable</h1><ResultState kind="error">Only the author of an active question can edit it.</ResultState></>
  }
  return <QuestionForm key={question?.id ?? 'new'} question={question} questions={questions} mutate={mutate} failFirst={failFirst} />
}

function QuestionForm({ question, questions, mutate, failFirst }: { question?: Question; questions: Question[]; mutate: Mutate; failFirst: boolean }) {
  const [draft, setDraft] = useState<Draft>(question ? normalizeDraft(question) : { title: '', body: '', moduleCode: '', moduleName: '' })
  const [validated, setValidated] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [simulated, setSimulated] = useState(false)
  const navigate = useNavigate()
  const id = useId()
  const normalized = normalizeDraft(draft)
  const invalid = (key: keyof Draft) => !normalized[key] || normalized[key].length > questionFields[key].max
  const back = question ? questionPath(question.id) : forumPath
  const modules = [...new Set(questions.map(item => item.moduleCode))].sort()
  const names = [...new Set(questions.map(item => item.moduleName))].sort()

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setValidated(true)
    const firstInvalid = (['title', 'moduleCode', 'moduleName', 'body'] as const).find(invalid)
    if (firstInvalid) { event.currentTarget.querySelector<HTMLElement>('[name="' + firstInvalid + '"]')?.focus(); return }
    if (failFirst && !simulated) { setSimulated(true); setSaveError('Couldn’t publish the question. Your draft is still here. Try again.'); return }
    const nextId = question?.id ?? crypto.randomUUID()
    try {
      mutate({ type: question ? 'edit-question' : 'create', id: nextId, draft: normalized })
      void navigate(questionPath(nextId), { state: question ? 'edited' : 'created', replace: true })
    } catch (failure) { setSaveError(failure instanceof Error ? failure.message : 'Couldn’t save the question.') }
  }

  function field(key: keyof Draft) {
    const spec = questionFields[key]
    const hasError = validated && invalid(key)
    const list = key === 'moduleCode' ? id + '-codes' : key === 'moduleName' ? id + '-names' : undefined
    const props = { id: id + key, name: key, value: draft[key], maxLength: spec.max, required: true, 'aria-invalid': hasError || undefined,
      'aria-describedby': hasError ? id + key + '-error' : list ? id + '-module-help' : undefined,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft(current => ({ ...current, [key]: event.target.value })),
    }
    return <div className="forum-form-field">
      <label htmlFor={props.id}>{spec.label}</label>
      {key === 'body' ? <textarea {...props} rows={5} placeholder="Explain what you’re trying to understand." /> :
        <input {...props} list={list} autoComplete="off" placeholder={key === 'moduleCode' ? 'e.g. RES204' : key === 'moduleName' ? 'e.g. Qualitative Research Methods' : 'What would you like to ask?'}
          onBlur={key === 'moduleCode' ? () => setDraft(current => ({ ...current, moduleCode: normalizeModuleCode(current.moduleCode) })) : undefined} />}
      {hasError && <span className="forum-error" id={id + key + '-error'} role="alert">{normalized[key] ? 'Use at most ' + spec.max + ' characters.' : spec.message}</span>}
    </div>
  }

  return <div className="forum-reading">
    <BackToForum />
    <section className="forum-editor">
      <div className="forum-editor-heading"><PenLine size={20} aria-hidden="true" /><h1 tabIndex={-1}>{question ? 'Edit question' : 'Ask Question'}</h1></div>
      <form className="forum-form" onSubmit={submit} noValidate>
        {field('title')}
        <div className="forum-form-fields">{field('moduleCode')}{field('moduleName')}</div>
        <p className="forum-module-help" id={id + '-module-help'}>Use a suggested module or enter your own.</p>
        <datalist id={id + '-codes'}>{modules.map(code => <option key={code} value={code} />)}</datalist>
        <datalist id={id + '-names'}>{names.map(name => <option key={name} value={name} />)}</datalist>
        {field('body')}
        {saveError && <p className="forum-error" role="alert">{saveError}</p>}
        <div className="forum-form-actions"><ActionButton type="submit" variant="primary">{question ? 'Save question' : 'Publish Question'}</ActionButton><Link to={back}>Cancel</Link></div>
      </form>
    </section>
  </div>
}

function PersonalActivity({ questions }: { questions: Question[] }) {
  const [params] = useSearchParams()
  const showReplies = params.get('tab') === 'replies'
  const own = questions.filter(question => question.author.id === forumStudent.id)
  const replies = questions.flatMap(question => question.replies.filter(reply => reply.author.id === forumStudent.id)
    .map(reply => ({ question, reply }))).sort((a, b) => Date.parse(b.reply.date) - Date.parse(a.reply.date))
  return <>
    <header className="forum-page-heading"><h1 tabIndex={-1}>My academic activity</h1><p>Find your questions and return to replies you posted.</p></header>
    <ForumNav />
    <section className="forum-reading forum-personal" aria-label="My academic contributions">
      <nav className="forum-personal-switch" aria-label="Activity type">
        <Link aria-current={!showReplies ? 'page' : undefined} to={forumPath + '/activity'}>My Questions</Link>
        <Link aria-current={showReplies ? 'page' : undefined} to={forumPath + '/activity?tab=replies'}>My Replies</Link>
      </nav>
      {showReplies ? replies.length ? <div className="forum-list">{replies.map(({ question, reply }) =>
        <article key={reply.id} className="forum-card">
          <ModuleLabel question={question} href={modulePath(question.moduleCode, forumPath)} />
          <h2><Link to={questionPath(question.id) + '#' + reply.id}>{question.title}<ArrowUpRight size={16} aria-hidden="true" /></Link></h2>
          <p className="forum-excerpt">{reply.body}</p>
          <div className="forum-reply-date"><DateStamp date={reply.date} /></div>
        </article>)}</div> : <ResultState kind="empty">You haven’t replied to any questions yet.</ResultState> :
        own.length ? <div className="forum-list">{own.map(question => <QuestionCard key={question.id} question={question} base={forumPath} />)}</div> :
          <ResultState kind="empty">You haven’t posted any questions yet.</ResultState>}
    </section>
  </>
}

function PreviewFrame({ children }: { children: ReactNode }) {
  const { pathname, hash } = useLocation()
  const navigate = useNavigate()
  const admin = pathname.startsWith(adminForumPath)
  const main = useRef<HTMLElement>(null)
  useEffect(() => {
    if (hash) return
    main.current?.querySelector('h1')?.focus({ preventScroll: true })
    window.scrollTo({ top: 0 })
  }, [pathname, hash])

  return <div className="workspace-shell" data-workspace={admin ? 'administrator' : 'student'} data-sidebar={admin ? 'hidden' : 'expanded'}>
    <header className="workspace-header">
      <Link className="wordmark" to={admin ? adminForumPath : forumPath}><span className="workspace-mark"><GraduationCap aria-hidden="true" /></span>CampusLink</Link>
      <AccountMenu studentWorkspace={false} pathname={pathname} verifiedStudent={false} profileName={admin ? forumAdmin.name : forumStudent.name}
        mode={admin ? 'administrator' : 'student'} onWorkspaceChange={mode => void navigate(mode === 'administrator' ? adminForumPath : forumPath)}>{null}</AccountMenu>
    </header>
    {!admin && <nav className="workspace-navigation" aria-label="Campus sections">
      {studentDestinations.map(({ to, label, mobileLabel, icon: Icon }) => to === forumPath
        ? <NavLink key={to} to={to} data-short={mobileLabel} aria-label={label}><Icon aria-hidden="true" /><span className="workspace-nav-label">{label}</span></NavLink>
        : <span key={to} className="forum-shell-preview-link" data-short={mobileLabel} aria-disabled="true" aria-label={label}><Icon aria-hidden="true" /><span className="workspace-nav-label">{label}</span></span>)}
    </nav>}
    <div className="workspace-content"><main ref={main} className="forum-preview">
      <div className="forum-preview-label">{admin ? 'Administrator design preview · fictional data' : 'Design preview · fictional data'}</div>
      {children}
    </main></div>
  </div>
}

export function ForumsPreview({ fixture, adminBase = adminForumPath, embedded = false }: { fixture: string | null; adminBase?: string; embedded?: boolean }) {
  const [questions, setQuestions] = useState(fixture === 'empty' ? [] : forumQuestions)
  const current = useRef(questions)
  const [state, setState] = useState<FeedState>(fixture === 'empty' || fixture === 'loading' || fixture === 'error' ? fixture : 'ready')
  const { pathname } = useLocation()
  const actor = pathname.startsWith(adminBase) ? forumAdmin : forumStudent

  function mutate(command: ForumCommand) {
    const next = updateForum(current.current, actor, command, new Date().toISOString())
    current.current = next
    setQuestions(next)
    setState('ready')
  }

  const content = <AdministratorForumPath.Provider value={adminBase}><Routes>
    <Route path={forumPath} element={<Discovery questions={questions} state={state} retry={() => setState('ready')} />} />
    <Route path={adminBase} element={<Discovery admin questions={questions} state={state} retry={() => setState('ready')} />} />
    <Route path={forumPath + '/question/:id'} element={<QuestionDetails key={pathname} questions={questions} mutate={mutate} />} />
    <Route path={adminBase + '/question/:id'} element={<QuestionDetails key={pathname} admin questions={questions} mutate={mutate} />} />
    <Route path={forumPath + '/new'} element={<QuestionEditor questions={questions} mutate={mutate} failFirst={fixture === 'submit-error'} />} />
    <Route path={forumPath + '/question/:id/edit'} element={<QuestionEditor editing questions={questions} mutate={mutate} />} />
    <Route path={forumPath + '/activity'} element={<PersonalActivity questions={questions} />} />
    <Route path="*" element={<><BackToForum /><h1 tabIndex={-1}>Academic Forums preview</h1><ResultState kind="empty">Open Academic Forums to continue the preview.</ResultState></>} />
  </Routes></AdministratorForumPath.Provider>
  return embedded ? <div className="forum-preview">{content}</div> : <PreviewFrame>{content}</PreviewFrame>
}
