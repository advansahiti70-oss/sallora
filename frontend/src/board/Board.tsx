import type { Board as BoardNow, BoardTable, Tap } from '@sallora/backend/contract'
import { useEffect, useRef, useState } from 'react'
import { call } from '../call'
import { Sheet } from '../components/Sheet'
import { StaffPage } from '../components/StaffPage'
import type { Language, Messages } from '../i18n/messages'
import { useLanguage } from '../i18n/useLanguage'
import { SignedIn, type SignedInPage } from '../people/SignedIn'
import { useHoldsStill } from '../useHoldsStill'
import { usePage } from '../usePage'
import './Board.css'
import { byUrgency, clock, isIn, needsSomebody, sectionsOf, sentenceFor, tableName, tapsFor, wordFor } from './logic'
import { useBoard } from './useBoard'
import { useSection } from './useSection'

/** The time on the server, ticking exactly when the timers change. */
function useNow(clockError: number): number {
  const [now, setNow] = useState(() => Date.now() + clockError)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const tick = () => {
      const time = Date.now() + clockError
      setNow(time)
      timer = setTimeout(tick, 1005 - (time % 1000))
    }
    tick()
    return () => clearTimeout(timer)
  }, [clockError])
  return now
}

/** For people who use a screen reader: the sentence of a table that has just started to need somebody. */
function useAnnouncement(board: BoardNow | null, section: string | null, language: Language): string {
  const [sentence, setSentence] = useState('')
  const known = useRef<number[] | null>(null)
  useEffect(() => {
    if (!board) return
    const calling = board.tables.filter((table) => needsSomebody(table) && isIn(section, table))
    const before = known.current
    known.current = calling.map((table) => table.number)
    const news = calling.filter((table) => before !== null && !before.includes(table.number))
    if (news.length > 0) setSentence(news.map((table) => sentenceFor(table, Date.parse(board.now), language)).join(' '))
  }, [board, section, language])
  return sentence
}

/** Without `onOpen` there is nothing to say about this table. */
type TileProps = { table: BoardTable; now: number; t: Messages; canTap: boolean; onOpen?: () => void }

function Tile({ table, now, t, canTap, onOpen }: TileProps) {
  const word = wordFor(table)
  const content = (
    <>
      <span className="tile__number">{tableName(table.number)}</span>
      <span className="tile__word">{t[word]}</span>
      {table.markedAs && table.markedAs !== word && <span className="tile__mark">{t[table.markedAs]}</span>}
      <span className="tile__timer">{clock(now - Date.parse(table.since))}</span>
    </>
  )
  if (!onOpen) {
    return (
      <div className="tile" data-state={word}>
        {content}
      </div>
    )
  }
  return (
    <button type="button" className="tile" data-state={word} disabled={!canTap} onClick={onOpen}>
      {content}
    </button>
  )
}

/** The staff's live table board (docs/rules-and-flows.md, Flow 2). Everybody sees the same, and a tap counts for everybody. */
function Board({ me, onSignedOut }: SignedInPage) {
  const { language, chooseLanguage, t } = useLanguage(me)
  const { board, connection, clockError, tap } = useBoard(onSignedOut)
  const now = useNow(clockError)
  const sections = sectionsOf(board?.tables ?? [])
  const { section, chooseSection } = useSection(sections)
  const [opened, setOpened] = useState<number | null>(null)
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState(false)

  const tables = board?.tables ?? []
  const shown = tables.filter((table) => isIn(section, table))
  const everyCall = tables.filter(needsSomebody).sort(byUrgency)
  const calling = everyCall.filter((table) => isIn(section, table))
  const holdsStill = useHoldsStill(calling.map((table) => table.number).join())
  const announcement = useAnnouncement(board, section, language)
  usePage({ title: calling.length > 0 ? `(${calling.length}) ${t.boardTitle}` : t.boardTitle, description: t.description, dark: true })

  // The roles table: an installer sees the board, but On my way, Served and Cleared are for the venue's own people.
  const tapsOn = (table: BoardTable) => (me.canTap ? tapsFor(table.state) : [])
  const canTap = connection === 'live' && !sending
  const send = async (table: number, what: Tap) => {
    setSending(true)
    const arrived = await tap(table, what)
    setSending(false)
    setFailed(!arrived)
    if (arrived) setOpened(null)
  }

  const signOut = async () => {
    const { ok } = await call('POST', '/api/sign-out')
    if (!ok) return setFailed(true)
    chooseSection(null) // the next person on this phone may look after other tables
    onSignedOut()
  }

  const boxSilent = tables.length > 0 && tables.every((table) => table.state === 'offline')
  const notice = connection === 'lost' ? t.noConnection : boxSilent ? t.boxSilent : failed ? t.tapFailed : null
  const up = tables.find((table) => table.number === opened && tapsOn(table).length > 0)
  const nothing = connection === 'lost' ? null : connection === 'not_allowed' ? t.notAllowed : board ? t.noTables : t.oneMoment

  return (
    <StaffPage venue={me.venue} language={language} onLanguage={chooseLanguage} notice={notice}>
      <h1 className="visually-hidden">{t.tables}</h1>
      <div className="visually-hidden" aria-live="polite">
        {announcement}
      </div>

      {tables.length === 0 ? (
        nothing && <p className="staff__nothing">{nothing}</p>
      ) : (
        <main className="board" data-live={connection === 'live'}>
          {sections.length > 1 && (
            <div className="sections" role="group" aria-label={t.section}>
              {[null, ...sections].map((name) => {
                const calls = everyCall.filter((table) => isIn(name, table)).length
                return (
                  <button key={name ?? ''} type="button" className="sections__option" aria-pressed={name === section} onClick={() => chooseSection(name)}>
                    {name ?? t.everySection}
                    {calls > 0 && <span className="sections__calls">{calls}</span>}
                  </button>
                )
              })}
            </div>
          )}

          {!boxSilent && (
            <section className="calls" aria-labelledby="calls-title">
              <h2 id="calls-title" className="staff__heading">
                {t.needsYou}
              </h2>
              {calling.length === 0 && <p className="calls__none">{t.nobodyNeedsYou}</p>}
              <ul className="calls__list">
                {calling.map((table) => {
                  const [answer] = tapsOn(table)
                  return (
                    <li key={table.number} className="call" data-state={table.state}>
                      <span className="call__number">{tableName(table.number)}</span>
                      <span className="call__what">
                        <span className="call__word">{t[table.state]}</span>
                        <span className="call__timer">{clock(now - Date.parse(table.since))}</span>
                      </span>
                      {answer && (
                        <button type="button" className="action" disabled={!canTap} onClick={() => holdsStill() && void send(table.number, answer)}>
                          {t[answer]}
                          <span className="visually-hidden"> {tableName(table.number)}</span>
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          <section className="tables" aria-labelledby="tables-title">
            <h2 id="tables-title" className="staff__heading">
              {section ?? t.allTables}
            </h2>
            <ul className="tables__grid">
              {shown.map((table) => (
                <li key={table.number}>
                  <Tile table={table} now={now} t={t} canTap={canTap} onOpen={tapsOn(table).length > 0 ? () => setOpened(table.number) : undefined} />
                </li>
              ))}
            </ul>
          </section>

          {up && (
            <Sheet
              key={up.number}
              title={
                <>
                  <span className="sheet__number">{tableName(up.number)}</span> {t[up.state]}
                </>
              }
              state={up.state}
              close={t.close}
              onClose={() => setOpened(null)}
            >
              <p className="sheet__timer">{clock(now - Date.parse(up.since))}</p>
              {tapsOn(up).map((what, i) => (
                <button key={what} type="button" className={i === 0 ? 'action' : 'action action--quiet'} disabled={!canTap} onClick={() => void send(up.number, what)}>
                  {t[what]}
                </button>
              ))}
            </Sheet>
          )}
        </main>
      )}

      <footer className="foot">
        <p className="foot__me">
          {me.name} · {t[me.role]}
        </p>
        <div className="foot__ways">
          {me.canInvite.length > 0 && (
            <a className="action action--quiet" href="/team">
              {t.team}
            </a>
          )}
          {me.canChangeSettings && (
            <a className="action action--quiet" href="/settings">
              {t.settings}
            </a>
          )}
          <button type="button" className="action action--quiet" onClick={() => void signOut()}>
            {t.signOut}
          </button>
        </div>
      </footer>
    </StaffPage>
  )
}

export default function BoardPage() {
  return <SignedIn page={Board} />
}
