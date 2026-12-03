import type { Board as BoardNow, BoardTable, Tap } from '@sallora/backend/contract'
import { useEffect, useRef, useState } from 'react'
import { LanguageSwitcher } from '../components/LanguageSwitcher'
import { Logo } from '../components/Logo'
import type { Language, Messages } from '../i18n/messages'
import { useLanguage } from '../i18n/useLanguage'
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

/** Just after the list has moved, a finger can land on the wrong table: a colleague was faster, or it was a double tap. */
const HOLD_STILL_MS = 700

/** Says whether a list has stood still long enough to trust a tap on it. */
function useHoldsStill(list: BoardTable[]): () => boolean {
  const movedAt = useRef(0)
  const order = list.map((table) => table.number).join()
  useEffect(() => {
    movedAt.current = performance.now()
  }, [order])
  return () => performance.now() - movedAt.current > HOLD_STILL_MS
}

type TileProps = { table: BoardTable; now: number; t: Messages; canTap: boolean; onOpen: () => void }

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
  if (tapsFor(table.state).length === 0) {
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

type SheetProps = { table: BoardTable; now: number; t: Messages; canTap: boolean; onTap: (tap: Tap) => void; onClose: () => void }

/** A table up close, with its buttons. It slides nowhere: the timer arc in the logo is our only animation (brand book). */
function Sheet({ table, now, t, canTap, onTap, onClose }: SheetProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])

  return (
    <dialog
      ref={dialog}
      className="sheet"
      data-state={table.state}
      aria-labelledby="sheet-title"
      onClose={onClose}
      onClick={(event) => event.target === event.currentTarget && event.currentTarget.close()} // a tap next to it
    >
      <div className="sheet__body">
        <h2 id="sheet-title" className="sheet__title">
          <span className="sheet__number">{tableName(table.number)}</span> {t[table.state]}
        </h2>
        <p className="sheet__timer">{clock(now - Date.parse(table.since))}</p>
        <div className="sheet__actions">
          {tapsFor(table.state).map((tap, i) => (
            <button key={tap} type="button" className={i === 0 ? 'action' : 'action action--quiet'} disabled={!canTap} onClick={() => onTap(tap)}>
              {t[tap]}
            </button>
          ))}
          <button type="button" className="action action--quiet" onClick={() => dialog.current?.close()}>
            {t.close}
          </button>
        </div>
      </div>
    </dialog>
  )
}

/** The staff's live table board (docs/rules-and-flows.md, Flow 2). Everybody sees the same, and a tap counts for everybody. */
export default function Board() {
  const { language, chooseLanguage, t } = useLanguage()
  const { board, connection, clockError, tap } = useBoard()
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
  const holdsStill = useHoldsStill(calling)
  const announcement = useAnnouncement(board, section, language)
  usePage({ title: calling.length > 0 ? `(${calling.length}) ${t.boardTitle}` : t.boardTitle, description: t.description, dark: true })

  const canTap = connection === 'live' && !sending
  const send = async (table: number, what: Tap) => {
    setSending(true)
    const arrived = await tap(table, what)
    setSending(false)
    setFailed(!arrived)
    if (arrived) setOpened(null)
  }

  const boxSilent = tables.length > 0 && tables.every((table) => table.state === 'offline')
  const notice = connection === 'lost' ? t.noConnection : boxSilent ? t.boxSilent : failed ? t.tapFailed : null
  const up = tables.find((table) => table.number === opened && tapsFor(table.state).length > 0)

  return (
    <div className="board" data-live={connection === 'live'}>
      <header className="board__top">
        <h1 className="board__title">
          <Logo className="board__logo" />
          <span className="visually-hidden">Sallora </span>
          <span className="board__venue">{board?.venue}</span>
        </h1>
        <LanguageSwitcher value={language} label={t.languageLabel} onChange={chooseLanguage} />
      </header>

      <div role="status">{notice && <p className="board__notice">{notice}</p>}</div>
      <div className="visually-hidden" aria-live="polite">
        {announcement}
      </div>

      {board === null ? (
        connection !== 'lost' && <p className="board__nothing">{connection === 'no_venue' ? t.noVenue : t.oneMoment}</p>
      ) : (
        <main className="board__main">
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
              <h2 id="calls-title" className="board__heading">
                {t.needsYou}
              </h2>
              {calling.length === 0 && <p className="calls__none">{t.nobodyNeedsYou}</p>}
              <ul className="calls__list">
                {calling.map((table) => {
                  const [answer] = tapsFor(table.state)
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
            <h2 id="tables-title" className="board__heading">
              {section ?? t.allTables}
            </h2>
            <ul className="tables__grid">
              {shown.map((table) => (
                <li key={table.number}>
                  <Tile table={table} now={now} t={t} canTap={canTap} onOpen={() => setOpened(table.number)} />
                </li>
              ))}
            </ul>
          </section>
        </main>
      )}

      {up && <Sheet key={up.number} table={up} now={now} t={t} canTap={canTap} onTap={(what) => void send(up.number, what)} onClose={() => setOpened(null)} />}
    </div>
  )
}
