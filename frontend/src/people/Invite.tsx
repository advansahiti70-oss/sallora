import type { Invitation, Me } from '@sallora/backend/contract'
import { useEffect, useState, type FormEvent } from 'react'
import { call, keepAsking, type Problem } from '../call'
import { Field, PasswordField } from '../components/Field'
import { StaffPage } from '../components/StaffPage'
import { fill } from '../i18n/messages'
import { useLanguage } from '../i18n/useLanguage'
import { usePage } from '../usePage'
import { Complaint } from './Complaint'
import { showContact, tokenIn } from './logic'
import { OneMoment } from './OneMoment'
import './People.css'

/** Replaces this page, so that nobody comes back to a link that is used up. */
const openTables = () => window.location.replace('/board')

/** What an invite link opens: joining a team (BR-24), or a new password (BR-26). */
export default function Invite() {
  const { language, chooseLanguage, t } = useLanguage()
  usePage({ title: t.invitePage, description: t.description, dark: true })
  const [token] = useState(() => tokenIn(window.location.hash))
  const [invitation, setInvitation] = useState<Invitation | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [sending, setSending] = useState(false)

  useEffect(
    () =>
      keepAsking<Invitation>(
        async (answer) => {
          if (answer.ok) return setInvitation(answer.data)
          // The link stays in their chat, and they tap it again when they want to see the tables.
          const me = answer.problem.error === 'link_over' ? await call<Me | null>('GET', '/api/me') : null
          if (me?.ok && me.data) openTables()
          else setProblem(answer.problem)
        },
        'POST',
        '/api/invite/open',
        { token },
      ),
    [token],
  )

  const accept = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const { name, password } = Object.fromEntries(new FormData(event.currentTarget))
    setSending(true)
    const answer = await call<Me>('POST', '/api/invite/accept', { token, name, password, language })
    if (answer.ok) return openTables()
    setSending(false)
    setProblem(answer.problem)
  }

  if (problem?.error === 'link_over') {
    return (
      <StaffPage language={language} onLanguage={chooseLanguage}>
        <main className="door">
          <h1 className="door__title">{t.linkOver}</h1>
          <p className="door__text">{t.linkOverHelp}</p>
          <div className="form">
            <a className="action action--signal" href="/board">
              {t.signIn}
            </a>
          </div>
        </main>
      </StaffPage>
    )
  }
  if (!invitation) return <OneMoment lost={problem !== null} />

  const { venue, role, asks } = invitation
  const contact = showContact(invitation.contact)
  return (
    <StaffPage language={language} onLanguage={chooseLanguage}>
      <main className="door">
        <h1 className="door__title">{asks === 'new_password' ? t.chooseNewPassword : fill(t.welcomeTo, { venue })}</h1>
        <p className="door__text">
          {asks === 'new_password' ? venue : fill(t.yourRole, { role: t[role] })}
          <br />
          {fill(asks === 'own_password' ? t.accountKnown : t.youSignInWith, { contact })}
        </p>
        <form className="form" noValidate onChange={() => setProblem(null)} onSubmit={(event) => void accept(event)}>
          {/* For the phone's password manager: whose password this is. */}
          <input type="text" name="contact" autoComplete="username" value={contact} readOnly hidden />
          {asks === 'name_and_password' && <Field label={t.yourName} name="name" autoComplete="given-name" autoCapitalize="words" maxLength={40} />}
          {asks === 'own_password' ? (
            <PasswordField label={t.password} autoComplete="current-password" t={t} />
          ) : (
            <PasswordField label={asks === 'new_password' ? t.newPassword : t.choosePassword} hint={t.passwordRule} autoComplete="new-password" t={t} />
          )}
          <Complaint problem={problem} t={t} />
          <button type="submit" className="action action--signal" disabled={sending}>
            {t.openTables}
          </button>
        </form>
      </main>
    </StaffPage>
  )
}
