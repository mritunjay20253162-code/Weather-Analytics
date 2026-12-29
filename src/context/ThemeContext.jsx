import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

/**
 * Theme management (light / dark)
 *
 * - The active theme is applied as a `dark` class on <html>; Tailwind and the
 *   CSS variables in src/index.css react to it.
 * - The user's explicit choice is saved in localStorage under `theme`.
 *   Until they choose, the app follows the operating-system preference and
 *   updates live if that preference changes.
 * - index.html contains a tiny inline script that applies the saved theme before
 *   React loads, so there is no flash of the wrong theme on page load.
 */

const STORAGE_KEY = 'theme'
const DEFAULT_THEME = 'dark' // used if neither a saved choice nor an OS preference is available

const ThemeContext = createContext(null)

function readStoredTheme() {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    return stored === 'light' || stored === 'dark' ? stored : null
  } catch {
    return null // storage can be blocked (private mode, strict browser settings)
  }
}

function getSystemTheme() {
  if (typeof window === 'undefined' || !window.matchMedia) return DEFAULT_THEME
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function applyTheme(theme, animate) {
  const root = document.documentElement
  if (animate) {
    root.classList.add('theme-switching')
    window.setTimeout(() => root.classList.remove('theme-switching'), 250)
  }
  root.classList.toggle('dark', theme === 'dark')
  root.style.colorScheme = theme

  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#020617' : '#f8fafc')
}

export function ThemeProvider({ children }) {
  // `explicit` is the user's saved choice (or null = follow the system)
  const [explicit, setExplicit] = useState(readStoredTheme)
  const [systemTheme, setSystemTheme] = useState(getSystemTheme)

  const theme = explicit ?? systemTheme

  // Follow OS-level changes while the user hasn't picked a theme themselves
  useEffect(() => {
    if (!window.matchMedia) return undefined
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (e) => setSystemTheme(e.matches ? 'dark' : 'light')
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  // Keep multiple open tabs in sync
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === STORAGE_KEY) setExplicit(e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : null)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  // Apply to the document whenever the effective theme changes
  const hasMounted = useRef(false)
  useEffect(() => {
    applyTheme(theme, hasMounted.current) // no animation for the very first paint
    hasMounted.current = true
  }, [theme])

  const setTheme = useCallback((next) => {
    if (next !== 'light' && next !== 'dark') return
    setExplicit(next)
    try {
      window.localStorage.setItem(STORAGE_KEY, next)
    } catch {
      /* ignore: the choice still applies for this session */
    }
  }, [])

  const toggleTheme = useCallback(() => setTheme(theme === 'dark' ? 'light' : 'dark'), [theme, setTheme])

  const value = useMemo(
    () => ({ theme, isDark: theme === 'dark', setTheme, toggleTheme }),
    [theme, setTheme, toggleTheme]
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>')
  return ctx
}
