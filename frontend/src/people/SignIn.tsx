import type { Me } from '@sallora/backend/contract'
import { useRef, useState } from 'react'
import { call, type Problem } from '../call'
import { ContactField, PasswordField } from '../components/Field'
import { StaffPage } from '../components/StaffPage'
import type { Language } from '../i18n/messages'
import { useLanguage } from '../i18n/useLanguage'
import { usePage } from '../usePage'
import { Complaint } from './Complaint'
import './People.css'

/** Everyone signs in with their own email address or phone number and their own password (BR-25). */
export function SignIn({ onSignedIn }: { onSignedIn: (me: Me) => void }) {
  const { language, chooseLanguage, t } = useLanguage()
  usePage({ title: t.signInPage, description: t.description, dark: true })
  const form = useRef<HTMLFormElement>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [sending, setSending] = useState(false)
  const [chosen, setChosen] = useState<Language>() // what somebody just chose here counts more than what their account says

  const send = async (venue?: number) => {
    if (!form.current || sending) return
    const { contact, password } = Object.fromEntries(new FormData(form.current))
    setSending(true)
    const answer = await call<Me>('POST', '/api/sign-in', { contact, password, venue, language: chosen })
    setSending(false)
    if (answer.ok) onSignedIn(answer.data)
    else setProblem(answer.problem)
  }

  return (
    <StaffPage
      language={language}
      onLanguage={(next) => {
        chooseLanguage(next)
        setChosen(next)
      }}
    >
      <main className="door">
        <h1 className="door__title">{t.signIn}</h1>
        <form
          ref={form}
          className="form"
          noValidate // the browser would complain in its own language
          onChange={() => setProblem(null)}
          onSubmit={(event) => {
            event.preventDefault()
            void send()
          }}
        >
          <ContactField label={t.emailOrPhone} autoComplete="username" />
          <PasswordField label={t.password} autoComplete="current-password" t={t} />
          {problem?.error === 'which_venue' ? (
            // Somebody with two jobs. Each venue stands alone, so they say where they are today.
            <div className="form__choice" role="group" aria-labelledby="which-venue">
              <p id="which-venue" className="field__label" role="alert">
                {t.whereToday}
              </p>
              {problem.venues.map(({ id, name }) => (
                <button key={id} type="button" className="action action--quiet" disabled={sending} onClick={() => void send(id)}>
                  {name}
                </button>
              ))}
            </div>
          ) : (
            <>
              <Complaint problem={problem} t={t} />
              <button type="submit" className="action action--signal" disabled={sending}>
                {t.signIn}
              </button>
            </>
          )}
        </form>
        <p className="door__help">{t.forgotPassword}</p>
        <p className="door__help">
          {t.firstTime}{' '}
          <a className="door__link" href="/sign-up">
            {t.startPilot}
          </a>
        </p>
      </main>
    </StaffPage>
  )
}
