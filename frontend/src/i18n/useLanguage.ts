import type { Me } from '@sallora/backend/contract'
import { useEffect, useState } from 'react'
import { call } from '../call'
import { LANGUAGES, messages, type Language } from './messages'

const STORAGE_KEY = 'sallora.language'

const isLanguage = (value: string | null): value is Language =>
  value !== null && (LANGUAGES as readonly string[]).includes(value)

/** The visitor's saved choice, else the first browser language we speak, else English. */
function startingLanguage(): Language {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (isLanguage(saved)) return saved
  } catch {
    // Storage can be blocked (private mode); the browser language still works.
  }
  for (const tag of navigator.languages ?? [navigator.language]) {
    const base = tag.toLowerCase().split('-')[0]
    if (isLanguage(base)) return base
  }
  return 'en'
}

function remember(language: Language) {
  try {
    localStorage.setItem(STORAGE_KEY, language)
  } catch {
    // Not saved; the page still switches.
  }
}

/** The language of the page. Somebody who is signed in has their own, and it comes along to every phone they use. */
export function useLanguage(me?: Me) {
  const [language, setLanguage] = useState<Language>(() => me?.language ?? startingLanguage())
  const t = messages[language]

  useEffect(() => {
    document.documentElement.lang = language
  }, [language])

  useEffect(() => {
    if (me) remember(me.language) // for the sign-in page, next time
  }, [me])

  const chooseLanguage = (next: Language) => {
    setLanguage(next)
    remember(next)
    if (me) void call('PATCH', '/api/me', { language: next }) // also for the alerts (BR-15); if it doesn't arrive, the page still switches
  }

  return { language, chooseLanguage, t }
}
