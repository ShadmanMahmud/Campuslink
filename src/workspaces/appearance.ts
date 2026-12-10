import { useEffect, useState } from 'react'

const appearanceKey = 'campuslink.appearance.v1'
const query = '(prefers-color-scheme: dark)'
export const appearances = ['light', 'dark', 'system'] as const
export type Appearance = typeof appearances[number]

export function parseAppearance(value: string | null): Appearance {
  return value === 'light' || value === 'dark' ? value : 'system'
}

export function useAppearance(initialAppearance?: Appearance) {
  const [appearance, setAppearance] = useState<Appearance>(() => {
    if (initialAppearance) return initialAppearance
    try { return parseAppearance(window.localStorage.getItem(appearanceKey)) }
    catch { return 'system' }
  })

  useEffect(() => {
    const system = window.matchMedia(query)
    function apply() {
      const dark = appearance === 'dark' || (appearance === 'system' && system.matches)
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0F172A' : '#F8FAFC')
    }
    function sync(event: StorageEvent) {
      if (event.key === appearanceKey || event.key === null) setAppearance(parseAppearance(event.newValue))
    }
    apply()
    if (appearance === 'system') system.addEventListener('change', apply)
    window.addEventListener('storage', sync)
    return () => {
      system.removeEventListener('change', apply)
      window.removeEventListener('storage', sync)
    }
  }, [appearance])

  function selectAppearance(value: Appearance) {
    setAppearance(value)
    try { window.localStorage.setItem(appearanceKey, value) } catch { /* Apply for this session. */ }
  }

  return { appearance, selectAppearance }
}
