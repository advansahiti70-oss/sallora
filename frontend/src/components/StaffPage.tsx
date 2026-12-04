import type { ReactNode } from 'react'
import { messages, type Language } from '../i18n/messages'
import { LanguageSwitcher } from './LanguageSwitcher'
import { Logo } from './Logo'
import './StaffPage.css'

type StaffPageProps = {
  /** The venue where somebody is signed in. */
  venue?: string
  language: Language
  onLanguage: (language: Language) => void
  /** What everybody has to know first, e.g. that there is no connection. */
  notice?: string | null
  children: ReactNode
}

/** The frame of every page for the people who work there, also while they sign in. */
export function StaffPage({ venue, language, onLanguage, notice, children }: StaffPageProps) {
  return (
    <div className="staff">
      <header className="staff__top">
        <div className="staff__name">
          <Logo className="staff__logo" />
          <span className="visually-hidden">Sallora </span>
          {venue && <span className="staff__venue">{venue}</span>}
        </div>
        <LanguageSwitcher value={language} label={messages[language].languageLabel} onChange={onLanguage} />
      </header>
      <div role="status">{notice && <p className="notice staff__notice">{notice}</p>}</div>
      {children}
    </div>
  )
}
