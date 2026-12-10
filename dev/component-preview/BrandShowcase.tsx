import { useEffect, useState } from 'react'
import { Menu, PanelLeft, ShieldCheck } from 'lucide-react'
import { parseAppearance } from '../../src/workspaces/appearance'
import './brand-showcase.css'

const candidates = [
  { id: 'a', name: 'Open curve', detail: 'Rounded C with a separate, inset L.' },
  { id: 'b', name: 'Cut corners', detail: 'Compact chamfered enclosure with an independent L.' },
  { id: 'c', name: 'Shared baseline', detail: 'Circular C joined to the foot of the L.' },
] as const
const sizes = [16, 24, 32, 48, 64, 96, 128]
const surfaces = ['headers', 'auth', 'icons'] as const
const roles = [
  { id: 'desktop', label: 'Student desktop header', workspace: 'Student workspace' },
  { id: 'mobile', label: 'Student mobile header', workspace: '' },
  { id: 'club', label: 'Leader & Officer header', workspace: 'Club Management' },
  { id: 'admin', label: 'University Administration header', workspace: 'University Administration' },
] as const

type Candidate = typeof candidates[number]['id']
type Surface = typeof surfaces[number]

function asset(candidate: Candidate, name: string) {
  return `/brand/${candidate}/${name}`
}

function Symbol({ candidate, size, treatment }: {
  candidate: Candidate; size: number; treatment?: 'light' | 'dark' | 'mono'
}) {
  if (treatment) return <img src={asset(candidate, `symbol-${treatment}.svg`)} width={size} height={size} alt="" />
  return <span className="brand-symbol">
    <img src={asset(candidate, 'symbol-light.svg')} width={size} height={size} alt="" />
    <img src={asset(candidate, 'symbol-dark.svg')} width={size} height={size} alt="" />
  </span>
}

function Wordmark({ candidate }: { candidate: Candidate }) {
  return <span className="brand-wordmark"><Symbol candidate={candidate} size={34} />CampusLink</span>
}

export function BrandShowcase({ params }: { params: URLSearchParams }) {
  const [candidate, setCandidate] = useState(candidates.find(item => item.id === params.get('variation')) ?? candidates[0])
  const [surface, setSurface] = useState<Surface>(surfaces.find(item => item === params.get('surface')) ?? 'headers')
  const [appearance, setAppearance] = useState(() => parseAppearance(params.get('theme')))

  useEffect(() => {
    const scheme = window.matchMedia('(prefers-color-scheme: dark)')
    function applyTheme() {
      document.documentElement.dataset.theme = appearance === 'system'
        ? (scheme.matches ? 'dark' : 'light')
        : appearance
    }
    applyTheme()
    scheme.addEventListener('change', applyTheme)
    return () => scheme.removeEventListener('change', applyTheme)
  }, [appearance])

  useEffect(() => {
    const favicon = document.createElement('link')
    favicon.rel = 'icon'
    favicon.href = asset(candidate.id, 'favicon.svg')
    document.head.append(favicon)
    return () => favicon.remove()
  }, [candidate])

  return <main className="brand-showcase">
    <header className="brand-intro">
      <div><p>CampusLink · Brand study</p><h1>Three ways to connect.</h1></div>
      <label>Appearance
        <select value={appearance} onChange={event => setAppearance(parseAppearance(event.target.value))}>
          <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
        </select>
      </label>
    </header>

    <fieldset className="brand-candidates">
      <legend>Compare variations</legend>
      <div className="brand-choice-grid">
        {candidates.map(item => <label key={item.id} className="brand-choice">
          <input type="radio" name="candidate" value={item.id} checked={item.id === candidate.id} onChange={() => setCandidate(item)} />
          <span className="brand-choice-art"><Symbol candidate={item.id} size={76} treatment="dark" /></span>
          <span><strong>{item.id.toUpperCase()} · {item.name}</strong><small>{item.detail}</small></span>
        </label>)}
      </div>
    </fieldset>

    <section className="brand-study" aria-labelledby="brand-study-title">
      <header className="brand-study-header">
        <h2 id="brand-study-title">{candidate.id.toUpperCase()} · {candidate.name}</h2>
        <label>Application
          <select value={surface} onChange={event => setSurface(surfaces.find(item => item === event.target.value) ?? 'headers')}>
            <option value="headers">Workspace headers</option><option value="auth">Login & registration</option><option value="icons">Icons & launch</option>
          </select>
        </label>
      </header>
      {surface === 'headers' && <>
        <div className="brand-examples">
          {roles.map(role => <figure key={role.id}>
            <figcaption>{role.label}</figcaption>
            <div className="brand-header-example" data-layout={role.id}>
              {role.id === 'desktop' ? <PanelLeft aria-hidden="true" size={16} /> : <Menu aria-hidden="true" size={16} />}
              <Wordmark candidate={candidate.id} />
              {role.workspace && <span className="brand-workspace-label">{role.workspace}</span>}
              {role.id === 'admin' && <ShieldCheck className="brand-admin-shield" aria-label="Administrator" role="img" size={18} />}
              <span className="brand-account" aria-label="Preview account" role="img">JD</span>
            </div>
          </figure>)}
        </div>
        <figure className="brand-scale">
          <figcaption>Small-size comparison</figcaption>
          <div className="brand-scale-items">{sizes.map(size => <span key={size}><Symbol candidate={candidate.id} size={size} /><small>{size} px</small></span>)}</div>
        </figure>
      </>}
      {surface === 'auth' && <div className="brand-examples">
        {[false, true].map(signUp => <figure key={String(signUp)}>
          <figcaption>{signUp ? 'Registration' : 'Login'}</figcaption>
          <div className="brand-auth-example">
            <div className="brand-auth-identity">
              <Wordmark candidate={candidate.id} />
              <p>Your campus. Connected.</p>
            </div>
            <div className="brand-auth-form">
              <h3>{signUp ? 'Create your account' : 'Log in'}</h3>
              <p>For verified Taylor’s University students.</p>
              <span className="brand-form-field">Student email</span>
              <span className="brand-form-field">Password</span>
              {signUp && <span className="brand-form-field">Confirm password</span>}
              <span className="brand-form-action">{signUp ? 'Create account' : 'Log in'}</span>
            </div>
          </div>
        </figure>)}
      </div>}
      {surface === 'icons' && <div className="brand-examples brand-icon-examples">
        <div className="brand-icon-column">
          <figure>
            <figcaption>Browser favicon</figcaption>
            <div className="brand-browser-tab"><img src={asset(candidate.id, 'favicon.svg')} width="16" height="16" alt="" /> CampusLink</div>
          </figure>
          <figure>
            <figcaption>Mobile & future PWA icon</figcaption>
            <div className="brand-app-example">
              <img src={asset(candidate.id, 'app-icon.svg')} width="84" height="84" alt="CampusLink app icon simulation" />
              <small>CampusLink</small>
            </div>
            <div className="brand-export-links" aria-label="Download icon sizes">
              {[192, 512, 1024].map(size => <a key={size} download={`campuslink-${candidate.id}-${size}.png`} href={asset(candidate.id, `icon-${size}.png`)}>{size} px</a>)}
            </div>
          </figure>
          <figure>
            <figcaption>Monochrome symbol</figcaption>
            <div className="brand-monochrome"><Symbol candidate={candidate.id} size={56} treatment="mono" /></div>
          </figure>
        </div>
        <figure>
          <figcaption>Static launch screen</figcaption>
          <img className="brand-launch-example" src={asset(candidate.id, 'launch.svg')} width="360" height="420" alt="CampusLink. Your campus. Connected." />
        </figure>
      </div>}
    </section>
  </main>
}
