import { useCallback, useEffect, useState } from 'react'
import type { Theme } from '@/components/atoms/ThemePicker'

/**
 * The chosen theme, shared by index.html and map.html through localStorage.
 * Both entries must accept the same list: a page that does not know a theme
 * would replace it with its own default and store that.
 */

const THEME_KEY = 'ran.theme'
/** Set to '1' once the visitor has picked a theme in the ThemePicker. */
const THEME_USER_SET_KEY = 'ran.theme.user'

const VALID_THEMES: Theme[] = [
  'ran-night',
  'ran-mist',
  'ran-ember',
  'ran-sakura',
  'ran-lavender',
  'ran-tomcat',
  'ran-teal',
  'ran-midnight',
  'ran-mint',
  'ran-butter',
  'ran-ji',
]

function isValidTheme(v: unknown): v is Theme {
  return VALID_THEMES.includes(v as Theme)
}

function loadTheme(): Theme {
  try {
    const v = localStorage.getItem(THEME_KEY)
    if (isValidTheme(v)) return v
  } catch {
    /* ignore */
  }
  return 'ran-night'
}

/**
 * @param adminDefault theme_settings.default_theme, used until the visitor picks one
 * @param follow keep up with changes made in another document (embedded map)
 */
export function useTheme(adminDefault: unknown, follow = false): [Theme, (t: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(loadTheme)

  useEffect(() => {
    document.body.setAttribute('data-theme', theme)
    try {
      localStorage.setItem(THEME_KEY, theme)
    } catch {
      /* ignore */
    }
  }, [theme])

  useEffect(() => {
    try {
      if (localStorage.getItem(THEME_USER_SET_KEY)) return
    } catch {
      /* ignore */
    }
    if (isValidTheme(adminDefault)) setTheme(adminDefault)
  }, [adminDefault])

  // Storage events only fire for changes made in other documents.
  useEffect(() => {
    if (!follow) return
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_KEY && isValidTheme(e.newValue)) setTheme(e.newValue)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [follow])

  const pick = useCallback((t: Theme) => {
    try {
      localStorage.setItem(THEME_USER_SET_KEY, '1')
    } catch {
      /* ignore */
    }
    setTheme(t)
  }, [])

  return [theme, pick]
}
