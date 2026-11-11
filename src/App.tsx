import './App.css'

const sections = [
  { id: 'marketplace', name: 'Marketplace', description: 'Buy, sell, and swap with fellow students.' },
  { id: 'events', name: 'Events', description: 'Find out what’s happening around campus.' },
  { id: 'academic-forums', name: 'Academic Forums', description: 'Ask questions and discuss coursework with your peers.' },
  { id: 'messages', name: 'Messages', description: 'Keep in touch with other students.' },
]

export default function App() {
  return (
    <>
      <header className="site-header">
        <div className="container header-content">
          <a className="wordmark" href="#home">CampusLink</a>
          <nav aria-label="Campus sections">
            <ul className="nav-list">
              {sections.map(({ id, name }) => (
                <li key={id}><a href={`#${id}`}>{name}</a></li>
              ))}
            </ul>
          </nav>
        </div>
      </header>

      <main className="container" id="home">
        <section className="welcome" aria-labelledby="welcome-title">
          <h1 id="welcome-title">Welcome to CampusLink</h1>
          <p>A place to connect with fellow students and discover what’s happening on campus.</p>
        </section>

        <section className="section-grid" aria-label="Upcoming campus features">
          {sections.map(({ id, name, description }) => (
            <section className="section-card" id={id} key={id} tabIndex={-1} aria-labelledby={`${id}-title`}>
              <h2 id={`${id}-title`}>{name}</h2>
              <p>{description}</p>
              <small>Coming soon</small>
            </section>
          ))}
        </section>
      </main>
    </>
  )
}
