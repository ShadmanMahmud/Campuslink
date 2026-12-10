import { useState } from 'react'
import { ArrowLeft, ArrowUpRight, Megaphone, ShieldCheck } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { CompactPages, CompactSearch, CompactToolbar } from '../../src/ui/CompactControls'
import { ActionButton, ResultState, StatusBadge } from '../../src/ui/InteractionControls'
import { VisualAvatar } from '../../src/ui/VisualMedia'
import { useConfirmation } from '../../src/ui/useConfirmation'
import { admin, messagingFixture } from './messaging/fixtures'
import { canStart } from './messaging/model'

const base = '/clubs/admin'
const directory = messagingFixture(null)
const students = directory.people.filter(person => canStart(directory, admin, person.id, { kind: 'official' }))
const programmes = ['Computer Science', 'Architecture', 'Business', 'Design']

export function StudentDirectoryPreview() {
  const { id } = useParams()
  const [search, setSearch] = useState('')
  const [exact, setExact] = useState(false)
  const [programme, setProgramme] = useState('')
  const [page, setPage] = useState(0)
  const [params] = useSearchParams()
  const records = students.map((student, index) => ({ ...student, programme: programmes[index % programmes.length] }))
  const chosen = records.find(student => student.id === id)
  const term = search.trim().toLowerCase()
  const rows = records.filter(student => (!programme || student.programme === programme) &&
    (!term || (exact ? student.studentId?.toLowerCase() === term : student.name.toLowerCase().includes(term))))
  if (id) return <section>
    <Link className="admin-back" to={base + '/students'}><ArrowLeft size={16} />Student directory</Link>
    {!chosen ? <ResultState kind="empty">Student unavailable in this preview.</ResultState> : <>
      <header className="admin-preview-person"><VisualAvatar name={chosen.name} /><div><h1>{chosen.name}</h1><StatusBadge tone="success" state="verified">Verified student</StatusBadge></div></header>
      <dl className="admin-preview-facts"><div><dt>Student ID</dt><dd>{chosen.studentId}</dd></div><div><dt>Programme</dt><dd>{chosen.programme}</dd></div><div><dt>University</dt><dd>Taylor’s University</dd></div></dl>
      <Link className="auth-button admin-inline-link" to={base + '/messages/new?student=' + chosen.id}>Message Student</Link>
    </>}
  </section>
  return <section><h1>Student directory</h1>
    <CompactToolbar aria-label="Student filters">
      <CompactSearch label={exact ? 'Search exact Student ID' : 'Search student name'} value={search} change={value => { setSearch(value); setPage(0) }} />
      <select aria-label="Student lookup method" value={exact ? 'id' : 'name'} onChange={event => { setExact(event.target.value === 'id'); setSearch(''); setPage(0) }}>
        <option value="name">Name</option><option value="id">Exact Student ID</option>
      </select>
      <select aria-label="Programme" value={programme} onChange={event => { setProgramme(event.target.value); setPage(0) }}>
        <option value="">All programmes</option>{programmes.map(item => <option key={item}>{item}</option>)}
      </select>
    </CompactToolbar>
    {params.has('loading') ? <ResultState kind="loading">Loading students…</ResultState> :
     params.has('error') ? <ResultState kind="error">Student directory unavailable.</ResultState> :
     !rows.length ? <ResultState kind="empty">No students match this search.</ResultState> :
     <ul className="admin-review-list">{rows.slice(page * 4, page * 4 + 4).map(student => <li key={student.id}>
       <div className="admin-preview-person"><VisualAvatar name={student.name} /><div><Link to={base + '/students/' + student.id}>{student.name}</Link><small>{student.studentId} · {student.programme} · Taylor’s University</small></div></div>
       <StatusBadge tone="success" state="verified">Verified</StatusBadge>
     </li>)}</ul>}
    <CompactPages page={page} more={rows.length > (page + 1) * 4} change={setPage} />
  </section>
}

const listings = [
  { id: 'drawing', title: 'Drawing tablet with stylus', seller: 'Aisha Tan', category: 'Electronics', status: 'Available', price: '180.00', description: 'A compact tablet for sketching and note-taking.' },
  { id: 'guide', title: 'Campus architecture field guide', seller: 'Maya Wong', category: 'Books', status: 'Reserved', price: '25.00', description: 'An illustrated reference for studio visits.' },
  { id: 'stand', title: 'Adjustable laptop stand', seller: 'Kavya Raman', category: 'Accessories', status: 'Sold', price: '35.00', description: 'Aluminium stand with a foldable base.' },
]
export function MarketplaceAdminPreview() {
  const { id } = useParams()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState('')
  const [reviewed, setReviewed] = useState<string[]>([])
  const confirm = useConfirmation()
  const current = listings.find(item => item.id === id)
  const rows = listings.filter(item => (!status || item.status === status) && (!category || item.category === category) &&
    [item.title, item.seller].some(value => value.toLowerCase().includes(query.trim().toLowerCase())))
  return <section><h1>Marketplace moderation</h1>
    {id ? <><Link className="admin-back" to={base + '/marketplace'}><ArrowLeft size={16} />All listings</Link>
      {current ? <article className="clubs-card"><h2>{current.title}</h2><p>{current.description}</p>
        <dl className="admin-preview-facts"><div><dt>Seller</dt><dd>{current.seller}</dd></div><div><dt>Status</dt><dd>{current.status}</dd></div><div><dt>Category</dt><dd>{current.category}</dd></div><div><dt>Price</dt><dd>RM {current.price}</dd></div></dl>
        {reviewed.includes(current.id) ? <p role="status">Review recorded in this preview.</p> : <button className="clubs-secondary" onClick={() => void confirm.confirm({
          title: 'Record a sample listing review?', description: 'Save the reason with this fictional listing review.', requiredReason: 'Review reason', confirmLabel: 'Record review',
        }, async () => setReviewed(previous => [...previous, current.id]))}>Record sample review</button>}
      </article> : <ResultState kind="empty">Listing unavailable.</ResultState>}
    </> : <>
      <CompactToolbar aria-label="Marketplace administration filters">
        <CompactSearch label="Search listing title or seller" value={query} change={setQuery} />
        <select aria-label="Listing category" value={category} onChange={event => setCategory(event.target.value)}><option value="">All categories</option>{listings.map(item => <option key={item.id}>{item.category}</option>)}</select>
        <select aria-label="Listing status" value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option>{listings.map(item => <option key={item.id}>{item.status}</option>)}</select>
      </CompactToolbar>
      {rows.length ? <ul className="admin-review-list">{rows.map(item => <li key={item.id}><div><Link to={base + '/marketplace/' + item.id}>{item.title}</Link><small>{item.seller} · {item.category}</small></div><StatusBadge state={item.status}>{item.status}</StatusBadge></li>)}</ul> : <ResultState kind="empty">No listings match the filters.</ResultState>}
    </>}{confirm.dialog}
  </section>
}

const audit = [
  { type: 'Clubs', action: 'Club application approved', record: 'Campus Zine Collective', actor: 'Nadia Rahman', time: '10 Dec 2026, 9:10 am MYT', reason: 'Application and founding requirements reviewed.' },
  { type: 'Events', action: 'Event revision approved', record: 'Open Studio Showcase', actor: 'Nadia Rahman', time: '9 Dec 2026, 3:20 pm MYT', reason: 'Revised schedule verified against venue availability.' },
  { type: 'Moderation', action: 'Club post archived', record: 'Duplicate meeting notice', actor: 'Nadia Rahman', time: '8 Dec 2026, 2:15 pm MYT', reason: 'Duplicate notice contained outdated arrangements.' },
]
export function AuditPreview() {
  const [type, setType] = useState('')
  const [page, setPage] = useState(0)
  const rows = audit.filter(item => !type || item.type === type)
  return <section><h1>Audit logs</h1><p>Sample records from individual administrative workflows.</p>
    <CompactToolbar aria-label="Audit filters"><select aria-label="Action area" value={type} onChange={event => { setType(event.target.value); setPage(0) }}><option value="">All areas</option>{audit.map(item => <option key={item.type}>{item.type}</option>)}</select></CompactToolbar>
    <ul className="admin-review-list">{rows.slice(page * 2, page * 2 + 2).map(item => <li key={item.action}><div><strong>{item.action} · {item.record}</strong><small>{item.actor} · {item.time}</small><p>{item.reason}</p></div><StatusBadge state="recorded">Recorded</StatusBadge></li>)}</ul>
    <CompactPages page={page} more={(page + 1) * 2 < rows.length} change={setPage} />
  </section>
}

const sample = { title: 'Library study spaces during revision week', body: 'Additional study rooms will open at the Student Centre throughout revision week.', state: 'Published' }
export function AnnouncementEditorPreview() {
  const [records, setRecords] = useState([sample])
  const [editing, setEditing] = useState<number | null>(null)
  const confirm = useConfirmation()
  const current = editing === null || editing < 0 ? undefined : records[editing]
  return <section><h1>University announcements</h1>
    <p className="admin-preview-person"><ShieldCheck size={17} aria-hidden="true" />Official university communication · Preview</p>
    {editing === null ? <>
      <button className="auth-button" onClick={() => setEditing(-1)}><Megaphone size={16} /> New Announcement</button>
      <ul className="admin-review-list">{records.map((item, index) => <li key={index}><div><strong>{item.title}</strong><p>{item.body}</p><StatusBadge state={item.state}>{item.state}</StatusBadge></div>
        {item.state !== 'Archived' && <div className="admin-quick"><button className="clubs-secondary" onClick={() => setEditing(index)}>Edit</button>
          <button className="clubs-secondary" onClick={() => void confirm.confirm({ title: 'Archive sample announcement?', description: 'Move this fictional announcement to the archived state.', confirmLabel: 'Archive' }, async () => {
            setRecords(previous => previous.map((entry, i) => i === index ? { ...entry, state: 'Archived' } : entry))
          })}>Archive</button></div>}
      </li>)}</ul>
    </> : <form key={editing} className="auth-form admin-announcement-editor" onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      const title = String(data.get('title') ?? '').trim(), body = String(data.get('body') ?? '').trim()
      if (!title || !body) return
      void confirm.confirm({ title: 'Publish sample announcement?', description: 'Store the announcement in this local preview.', confirmLabel: 'Publish in preview' }, async () => {
        const entry = { title, body, state: 'Published' }
        setRecords(previous => editing < 0 ? [entry, ...previous] : previous.map((item, index) => index === editing ? entry : item))
        setEditing(null)
      })
    }}>
      <h2>{current ? 'Edit announcement' : 'New announcement'}</h2>
      <label>Title<input name="title" required maxLength={160} defaultValue={current?.title} /></label>
      <label className="cl-field">Announcement<textarea name="body" required maxLength={6000} defaultValue={current?.body} rows={6} /></label>
      <div className="admin-quick"><ActionButton type="submit" variant="primary">Review publication <ArrowUpRight size={15} aria-hidden="true" /></ActionButton><ActionButton variant="ghost" onClick={() => setEditing(null)}>Cancel</ActionButton></div>
    </form>}{confirm.dialog}
  </section>
}
