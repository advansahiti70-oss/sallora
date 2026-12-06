import type { SettingsField, SettingsPage as Page } from '@sallora/backend/contract'
import { useEffect, useState, type FormEvent } from 'react'
import { call, keepAsking, type Problem } from '../call'
import { Field } from '../components/Field'
import { StaffPage } from '../components/StaffPage'
import { fill } from '../i18n/messages'
import { useLanguage } from '../i18n/useLanguage'
import { usePage } from '../usePage'
import { Complaint } from './Complaint'
import { checkMinutes, complaint, fieldOf } from './logic'
import './People.css'
import { SignedIn, type SignedInPage } from './SignedIn'

const FIELDS: SettingsField[] = ['waitingMinutes', 'clearingMinutes']

/** Leaves for the board, for whoever may not be here. The back end would refuse them anyway (403). */
const toBoard = () => window.location.replace('/board')

/** Flow 1, step 0: the waiting time and the clearing time of the venue (BR-09, BR-10). For the owner and the managers. */
function Settings({ me, onSignedOut }: SignedInPage) {
  const { language, chooseLanguage, t } = useLanguage(me)
  usePage({ title: t.settingsPage, description: t.description, dark: true })
  const [page, setPage] = useState<Page | null>(null)
  const [lost, setLost] = useState(false)
  const [wrong, setWrong] = useState<Partial<Record<SettingsField, Problem>>>({})
  const [problem, setProblem] = useState<Problem | null>(null)
  const [sending, setSending] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (!me.canChangeSettings) return toBoard()
    return keepAsking<Page>(
      (answer) => {
        setLost(!answer.ok)
        if (answer.ok) setPage(answer.data)
        else if (answer.problem.error === 'signed_out') onSignedOut()
        else if (answer.problem.error === 'not_allowed') toBoard()
      },
      'GET',
      '/api/settings',
    )
  }, [me.canChangeSettings, onSignedOut])

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!page || sending) return
    const form = event.currentTarget
    const written = Object.fromEntries(new FormData(form))
    const change: Partial<Record<SettingsField, number>> = {}
    const found: Partial<Record<SettingsField, Problem>> = {}
    for (const field of FIELDS) {
      const checked = checkMinutes(field, String(written[field] ?? ''), page.limits)
      if (typeof checked === 'number') change[field] = checked
      else found[field] = checked
    }
    setWrong(found)
    setProblem(null)
    setSaved(false)
    const first = FIELDS.find((field) => found[field])
    if (first) return form.querySelector<HTMLElement>(`[name="${first}"]`)?.focus()

    setSending(true)
    const answer = await call<Page>('PATCH', '/api/settings', change)
    setSending(false)
    if (answer.ok) {
      setPage(answer.data)
      setSaved(true)
      return
    }
    const { error } = answer.problem
    if (error === 'signed_out') return onSignedOut()
    if (error === 'not_allowed') return toBoard()
    const field = fieldOf(answer.problem)
    if (field === 'waitingMinutes' || field === 'clearingMinutes') setWrong({ [field]: answer.problem })
    else setProblem(answer.problem)
  }

  const forget = (name: string) => {
    setSaved(false)
    setWrong((before) => Object.fromEntries(Object.entries(before).filter(([field]) => field !== name)))
  }
  const minutesField = (field: SettingsField, label: string, hint: string) => {
    if (!page) return null
    const { min, max } = page.limits[field]
    const found = wrong[field]
    return (
      <Field
        label={label}
        hint={fill(hint, { min, max })}
        name={field}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        defaultValue={page.settings[field]}
        error={found ? complaint(found, t) : null}
      />
    )
  }

  return (
    <StaffPage venue={me.venue} language={language} onLanguage={chooseLanguage} notice={lost && page ? t.tryingAgain : null}>
      {/* The same narrow column as the team page. */}
      <main className="team">
        <div className="team__top">
          <h1 className="team__title">{t.settings}</h1>
          <a className="action action--quiet" href="/board">
            {t.tables}
          </a>
        </div>

        {page === null ? (
          <p className="staff__nothing">{lost ? t.tryingAgain : t.oneMoment}</p>
        ) : (
          <form
            className="form"
            noValidate // the browser would complain in its own language
            onChange={(event) => forget((event.nativeEvent.target as HTMLInputElement).name)}
            onSubmit={(event) => void save(event)}
          >
            {minutesField('waitingMinutes', t.waitingTime, t.waitingTimeHint)}
            {minutesField('clearingMinutes', t.clearingTime, t.clearingTimeHint)}
            <Complaint problem={problem} t={t} />
            <div role="status" className="complaint">
              {saved && <p className="notice">{t.saved}</p>}
            </div>
            <button type="submit" className="action action--signal" disabled={sending}>
              {sending ? t.oneMoment : t.save}
            </button>
          </form>
        )}
      </main>
    </StaffPage>
  )
}

export default function SettingsPage() {
  return <SignedIn page={Settings} />
}
