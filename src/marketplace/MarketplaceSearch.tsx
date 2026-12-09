import { CircleX, Search, X } from 'lucide-react'
import { IconButton } from '../ui/CompactControls'
import { nextOptionIndex } from '../ui/optionNavigation'
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { searchDelay, suggestListingTitles } from './marketplaceApi'
import useMarketplaceLoad from './useMarketplaceLoad'

type SearchProps = {
  value: string
  category: string
  onSearch: (value: string) => void
  onCommit: (value: string) => void
}

export default function MarketplaceSearch({ value, category, onSearch, onCommit }: SearchProps) {
  const area = useRef<HTMLFormElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const listId = useId()
  const fieldId = useId()
  const toggle = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (visible) input.current?.focus()
    else if (returnFocus.current) {
      returnFocus.current = false
      toggle.current?.focus()
    }
  }, [visible])
  function collapse() {
    returnFocus.current = true
    setVisible(false)
    close()
  }
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const term = value.trim()
  const expanded = visible && open && Boolean(term)
  const load = useCallback(
    (signal: AbortSignal) => expanded ? suggestListingTitles(term, category, signal) : Promise.resolve([]),
    [expanded, term, category],
  )
  const result = useMarketplaceLoad(load, 'Suggestions are unavailable. You can still search for listings.', 0, searchDelay)
  const titles = expanded ? result?.data ?? [] : []
  const activeTitle = titles[activeIndex]

  function close() {
    setOpen(false)
    setActiveIndex(-1)
  }

  useEffect(() => {
    if (!open) return
    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !area.current?.contains(event.target)) close()
    }
    document.addEventListener('pointerdown', dismissOutside)
    return () => document.removeEventListener('pointerdown', dismissOutside)
  }, [open])

  function select(title: string) {
    onCommit(title)
    input.current?.focus()
    close()
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && activeTitle) {
      event.preventDefault()
      select(activeTitle)
    } else if (term && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      setOpen(true)
      if (titles.length > 0) {
        const step = event.key === 'ArrowDown' ? 1 : -1
        setActiveIndex(index => nextOptionIndex(index, titles.length, step))
      }
    }
  }

  const status = !result ? 'Finding suggestions…' : result.error ??
    (titles.length ? `${titles.length} suggestions available.` : 'No matching products found.')

  return (
    <form
      className="marketplace-search"
      ref={area}
      onSubmit={(event) => {
        event.preventDefault()
        onCommit(term)
        close()
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close()
      }}
      onKeyDown={event => {
        if (visible && event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          collapse()
        }
      }}
    >
      <button ref={toggle} type="button" className="marketplace-search-trigger" aria-label="Search listings" title={term ? `Search listings: ${term}` : 'Search listings'} aria-expanded={visible} aria-controls={visible ? fieldId : undefined} onClick={() => setVisible(true)}>
        <Search size={16} aria-hidden="true" />
        {!visible && term && <span className="activity-search-dot" aria-hidden="true" />}
      </button>
      {!visible && term && <span className="activity-sr-only">Search filter active: {value}</span>}
      {visible && (
        <div className="marketplace-search-expanded" id={fieldId}>
          <div className="marketplace-search-field">
            <Search size={16} aria-hidden="true" className="marketplace-search-glyph" />
            <label><span className="activity-sr-only">Search listings</span>
              <input
                ref={input}
                type="search"
                name="search"
                role="combobox"
                autoComplete="off"
                aria-autocomplete="list"
                aria-expanded={expanded}
                aria-controls={expanded ? listId : undefined}
                aria-activedescendant={activeTitle ? `${listId}-${activeIndex}` : undefined}
                value={value}
                maxLength={120}
                placeholder="Search by title"
                onFocus={() => setOpen(true)}
                onChange={(event) => {
                  setActiveIndex(-1)
                  setOpen(true)
                  onSearch(event.target.value)
                }}
                onKeyDown={handleKey}
              />
            </label>
            {value && <IconButton label="Clear search" onClick={() => { onSearch(''); onCommit(''); close(); input.current?.focus() }}><CircleX size={16} aria-hidden="true" /></IconButton>}
            <IconButton label="Close search" onClick={collapse}><X size={16} aria-hidden="true" /></IconButton>
          </div>
          {expanded && (
            <div className="marketplace-suggestions">
              <ul id={listId} role="listbox" aria-label="Product title suggestions" aria-busy={!result}>
                {titles.map((title, index) => (
                  <li
                    key={title}
                    id={`${listId}-${index}`}
                    role="option"
                    aria-selected={index === activeIndex}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => select(title)}
                  >
                    <Search size={15} aria-hidden="true" />{title}
                  </li>
                ))}
              </ul>
              <p role="status" className={titles.length ? 'suggestion-announcement' : 'suggestion-status'}>{status}</p>
            </div>
          )}
        </div>
      )}
    </form>
  )
}
