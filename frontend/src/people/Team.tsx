import type { NewLink, Team as TeamNow } from '@sallora/backend/contract'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { call, keepAsking, type Answer, type Problem } from '../call'
import { ContactField } from '../components/Field'
import { Sheet } from '../components/Sheet'
import { StaffPage } from '../components/StaffPage'
import { fill, type Messages } from '../i18n/messages'
import { useLanguage } from '../i18n/useLanguage'
import { useHoldsStill } from '../useHoldsStill'
import { usePage } from '../usePage'
import { Complaint } from './Complaint'
import { complaint, day, inviteUrl, showContact } from './logic'
import './People.css'
import { SignedIn, type SignedInPage } from './SignedIn'

/** A link that was just made, ready to send. Nobody can see it a second time: the back end only keeps a hash of it. */
function LinkToSend({ link, venue, t }: { link: NewLink; venue: string; t: Messages }) {
  const url = inviteUrl(window.location.origin, link.token)
  const shown = useRef<HTMLParagraphElement>(null)
  const [copied, setCopied] = useState(false)
  const canShare = 'share' in navigator

  const share = () => navigator.share({ text: `${fill(t.shareText, { venue })}\n${url}` }).catch(() => {}) // they changed their mind
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      if (shown.current) getSelection()?.selectAllChildren(shown.current) // the browser said no: now they can copy it by hand
    }
  }

  return (
    <>
      <p ref={shown} className="link">
        {url}
      </p>
      {canShare && (
        <button type="button" className="action" onClick={() => void share()}>
          {t.shareLink}
        </button>
      )}
      <button type="button" className={canShare ? 'action action--quiet' : 'action'} onClick={() => void copy()}>
        <span aria-live="polite">{copied ? t.copied : t.copyLink}</span>
      </button>
    </>
  )
}

type Opened = { what: 'person'; id: number; remove?: boolean } | { what: 'link'; id: number } | { what: 'new_link'; link: NewLink }

/** Who works here, and the links with which they join (BR-24), get a new password (BR-26) and leave (BR-27). */
function Team({ me, onSignedOut }: SignedInPage) {
  const { language, chooseLanguage, t } = useLanguage(me)
  usePage({ title: t.teamPage, description: t.description, dark: true })
  const [team, setTeam] = useState<TeamNow | null>(null)
  const [lost, setLost] = useState(false)
  const [opened, setOpened] = useState<Opened | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [sending, setSending] = useState(false)
  /** A colleague was faster: the person or the link is gone already. Said at the top, with the team as it is now. */
  const [news, setNews] = useState<string | null>(null)

  useEffect(() => {
    const hear = (answer: Answer<TeamNow>) => {
      setLost(!answer.ok)
      if (answer.ok) setTeam(answer.data)
      else if (answer.problem.error === 'signed_out') onSignedOut()
      else if (answer.problem.error === 'not_allowed') window.location.replace('/board') // a waiter typed the address
    }
    let stop = keepAsking(hear, 'GET', '/api/team')
    // Back from WhatsApp: perhaps somebody has opened their link in the meantime.
    const lookAgain = () => {
      if (document.visibilityState !== 'visible') return
      stop()
      stop = keepAsking(hear, 'GET', '/api/team')
    }
    document.addEventListener('visibilitychange', lookAgain)
    window.addEventListener('focus', lookAgain)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', lookAgain)
      window.removeEventListener('focus', lookAgain)
    }
  }, [onSignedOut])

  const show = (next: Opened | null) => {
    setProblem(null)
    setNews(null)
    setOpened(next)
  }

  /** Sends a change. Undefined means that it didn't work, and the screen says why. */
  const change = async <T,>(...what: Parameters<typeof call>): Promise<T | undefined> => {
    setProblem(null)
    setSending(true)
    const answer = await call<T>(...what)
    setSending(false)
    if (answer.ok) return answer.data
    const { error } = answer.problem
    if (error === 'signed_out') {
      onSignedOut()
    } else if (error === 'not_in_team' || error === 'link_over') {
      const now = await call<TeamNow>('GET', '/api/team')
      if (now.ok) setTeam(now.data)
      show(null)
      setNews(complaint(answer.problem, t))
    } else {
      setProblem(answer.problem)
    }
  }

  const makeLink = async (path: string, body?: object) => {
    const made = await change<{ link: NewLink; team: TeamNow }>('POST', path, body)
    if (!made) return false
    setTeam(made.team)
    show({ what: 'new_link', link: made.link })
    return true
  }

  const takeAway = async (path: string) => {
    const next = await change<TeamNow>('DELETE', path)
    if (!next) return
    setTeam(next)
    show(null)
  }

  const invite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const { contact, role = me.canInvite[0] } = Object.fromEntries(new FormData(form))
    if (await makeLink('/api/team/links', { contact, role })) form.reset()
  }

  const person = opened?.what === 'person' ? team?.people.find(({ id }) => id === opened.id) : undefined
  const link = opened?.what === 'link' ? team?.links.find(({ id }) => id === opened.id) : undefined
  const sure = opened?.what === 'person' && opened.remove === true
  const holdsStill = useHoldsStill(String(sure)) // a double tap on Remove must not answer the question that follows

  return (
    <StaffPage venue={me.venue} language={language} onLanguage={chooseLanguage} notice={lost && team ? t.tryingAgain : news}>
      <main className="team">
        <div className="team__top">
          <h1 className="team__title">{t.team}</h1>
          <a className="action action--quiet" href="/board">
            {t.tables}
          </a>
        </div>

        {team === null ? (
          <p className="staff__nothing">{lost ? t.tryingAgain : t.oneMoment}</p>
        ) : (
          <>
            <section aria-labelledby="invite-title">
              <h2 id="invite-title" className="staff__heading">
                {t.inviteSomebody}
              </h2>
              <form className="form" noValidate onChange={() => setProblem(null)} onSubmit={(event) => void invite(event)}>
                <ContactField label={t.emailOrPhone} autoComplete="off" />
                {me.canInvite.length > 1 && (
                  <fieldset className="roles">
                    <legend className="field__label">{t.role}</legend>
                    {me.canInvite.map((role) => (
                      <label key={role} className="roles__option">
                        <input type="radio" name="role" value={role} defaultChecked={role === 'waiter'} className="visually-hidden" />
                        {t[role]}
                      </label>
                    ))}
                  </fieldset>
                )}
                <Complaint problem={opened ? null : problem} t={t} />
                <button type="submit" className="action action--signal" disabled={sending}>
                  {t.makeLink}
                </button>
              </form>
            </section>

            {team.links.length > 0 && (
              <section aria-labelledby="links-title">
                <h2 id="links-title" className="staff__heading">
                  {t.openLinks}
                </h2>
                <ul className="people">
                  {team.links.map(({ id, name, contact, role, until }) => (
                    <li key={id}>
                      <button type="button" className="person" onClick={() => show({ what: 'link', id })}>
                        <span className="person__name">{name ?? showContact(contact)}</span>
                        <span className="person__more">
                          {name ? t.newPassword : t[role]} · {fill(t.worksUntil, { date: day(until, t) })}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section aria-labelledby="people-title">
              <h2 id="people-title" className="staff__heading">
                {me.venue}
              </h2>
              <ul className="people">
                {team.people.map(({ id, name, role, contact, isMe, canChange }) => {
                  const content = (
                    <>
                      <span className="person__name">
                        {name} {isMe && `(${t.you})`}
                      </span>
                      <span className="person__more">{contact ? `${t[role]} · ${showContact(contact)}` : t[role]}</span>
                    </>
                  )
                  return (
                    <li key={id}>
                      {canChange ? (
                        <button type="button" className="person" onClick={() => show({ what: 'person', id })}>
                          {content}
                        </button>
                      ) : (
                        <div className="person">{content}</div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          </>
        )}
      </main>

      {opened?.what === 'new_link' && (
        <Sheet title={fill(t.sendLink, { contact: showContact(opened.link.contact) })} close={t.close} onClose={() => show(null)}>
          <p className="sheet__text">{fill(t.worksOnce, { date: day(opened.link.until, t) })}</p>
          <LinkToSend link={opened.link} venue={me.venue} t={t} />
        </Sheet>
      )}

      {person && (
        <Sheet title={person.name} close={sure ? t.keep : t.close} onClose={() => show(null)}>
          <p className="sheet__text">{sure ? fill(t.reallyRemove, { name: person.name }) : `${t[person.role]} · ${showContact(person.contact ?? '')}`}</p>
          <Complaint problem={problem} t={t} />
          {sure ? (
            <button type="button" className="action" disabled={sending} onClick={() => holdsStill() && void takeAway(`/api/team/people/${person.id}`)}>
              {t.remove}
            </button>
          ) : (
            <>
              <button type="button" className="action" disabled={sending} onClick={() => void makeLink(`/api/team/people/${person.id}/links`)}>
                {t.newPassword}
              </button>
              <button type="button" className="action action--quiet" disabled={sending} onClick={() => show({ what: 'person', id: person.id, remove: true })}>
                {t.remove}
              </button>
            </>
          )}
        </Sheet>
      )}

      {link && (
        <Sheet title={link.name ?? showContact(link.contact)} close={t.close} onClose={() => show(null)}>
          <p className="sheet__text">
            {link.name ? t.newPassword : t[link.role]} · {fill(t.worksUntil, { date: day(link.until, t) })}
          </p>
          <Complaint problem={problem} t={t} />
          {!link.name && (
            <button type="button" className="action" disabled={sending} onClick={() => void makeLink('/api/team/links', { contact: link.contact, role: link.role })}>
              {t.newLink}
            </button>
          )}
          <button type="button" className="action action--quiet" disabled={sending} onClick={() => void takeAway(`/api/team/links/${link.id}`)}>
            {t.cancelLink}
          </button>
        </Sheet>
      )}
    </StaffPage>
  )
}

export default function TeamPage() {
  return <SignedIn page={Team} />
}
