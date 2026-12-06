import type { Country, Me, SignUpField } from '@sallora/backend/contract'
import { useState, type FormEvent } from 'react'
import { call, type Problem } from '../call'
import { ContactField, Field, PasswordField } from '../components/Field'
import { StaffPage } from '../components/StaffPage'
import { useLanguage } from '../i18n/useLanguage'
import { usePage } from '../usePage'
import { Complaint } from './Complaint'
import { checkSignUp, complaint, fieldOf } from './logic'
import './People.css'

const COUNTRIES: Country[] = ['XK', 'MK']

/**
 * A café owner starts a free pilot (BR-18, BR-24): the venue and the owner's account in one go, and then the board opens.
 * Managers and waiters don't sign up here: the owner invites them from the team page.
 */
export default function SignUp() {
  const { language, chooseLanguage, t } = useLanguage()
  usePage({ title: t.signUpPage, description: t.description, dark: true })
  /** What is wrong, field by field, so that each message stands right under its field. */
  const [wrong, setWrong] = useState<Partial<Record<SignUpField, Problem>>>({})
  /** A problem that belongs to no field, e.g. no connection. */
  const [problem, setProblem] = useState<Problem | null>(null)
  const [sending, setSending] = useState(false)

  const showWrong = (form: HTMLFormElement, found: Partial<Record<SignUpField, Problem>>) => {
    setWrong(found)
    const first = Object.keys(found)[0]
    form.querySelector<HTMLElement>(`[name="${first}"]`)?.focus()
  }

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (sending) return
    const form = event.currentTarget
    const fields = Object.fromEntries(new FormData(form))
    setProblem(null)
    const found = checkSignUp(fields)
    if (Object.keys(found).length > 0) return showWrong(form, found)

    setWrong({})
    setSending(true)
    const answer = await call<Me>('POST', '/api/sign-up', { ...fields, language })
    // Signed in now. Replace, so that the back button doesn't lead to a form that is done.
    if (answer.ok) return window.location.replace('/board')
    setSending(false)
    const field = fieldOf(answer.problem) as SignUpField | null
    if (field) showWrong(form, { [field]: answer.problem })
    else setProblem(answer.problem)
  }

  /** Whoever changes a field has read its message. */
  const forget = (name: string) => setWrong((before) => Object.fromEntries(Object.entries(before).filter(([field]) => field !== name)))
  const errorOf = (field: SignUpField) => {
    const found = wrong[field]
    return found ? complaint(found, t) : null
  }
  const countryError = errorOf('country')

  return (
    <StaffPage language={language} onLanguage={chooseLanguage}>
      <main className="door">
        <h1 className="door__title">{t.startPilot}</h1>
        <p className="door__text">{t.signUpText}</p>
        <form
          className="form"
          noValidate // the browser would complain in its own language
          onChange={(event) => forget((event.nativeEvent.target as HTMLInputElement).name)}
          onSubmit={(event) => void send(event)}
        >
          <Field label={t.venueName} name="venue" autoComplete="organization" maxLength={60} error={errorOf('venue')} />
          <Field label={t.city} name="city" autoComplete="address-level2" maxLength={40} error={errorOf('city')} />
          <div className="field" data-wrong={Boolean(countryError)}>
            <fieldset className="roles" aria-describedby={countryError ? 'country-error' : undefined}>
              <legend className="field__label">{t.country}</legend>
              {COUNTRIES.map((code) => (
                <label key={code} className="roles__option">
                  <input type="radio" name="country" value={code} className="visually-hidden" />
                  {t[code]}
                </label>
              ))}
            </fieldset>
            {countryError && (
              <p id="country-error" className="field__error">
                {countryError}
              </p>
            )}
          </div>
          <Field label={t.ownerName} name="name" autoComplete="name" autoCapitalize="words" maxLength={40} error={errorOf('name')} />
          <ContactField label={t.emailOrPhone} autoComplete="username" error={errorOf('contact')} />
          <PasswordField label={t.choosePassword} hint={t.passwordRule} autoComplete="new-password" t={t} error={errorOf('password')} />
          <Complaint problem={problem} t={t} />
          <button type="submit" className="action action--signal" disabled={sending}>
            {sending ? t.oneMoment : t.startPilot}
          </button>
        </form>
        <p className="door__help">
          {t.haveAccount}{' '}
          <a className="door__link" href="/board">
            {t.signIn}
          </a>
        </p>
      </main>
    </StaffPage>
  )
}
