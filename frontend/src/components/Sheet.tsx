import { useLayoutEffect, useRef, type ReactNode } from 'react'
import './Sheet.css'

type SheetProps = {
  title: ReactNode
  /** The word on the last button. It closes the sheet, like a tap next to it. */
  close: string
  onClose: () => void
  /** On the board: the state of the table, for its colour. */
  state?: string
  children: ReactNode
}

/** One thing up close, with its buttons. It slides nowhere: the timer arc in the logo is our only animation (brand book). */
export function Sheet({ title, close, onClose, state, children }: SheetProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => dialog.current?.showModal(), [])

  return (
    <dialog
      ref={dialog}
      className="sheet"
      data-state={state}
      aria-labelledby="sheet-title"
      onClose={onClose}
      onClick={(event) => event.target === event.currentTarget && event.currentTarget.close()} // a tap next to it
    >
      <div className="sheet__body">
        <h2 id="sheet-title" className="sheet__title">
          {title}
        </h2>
        {children}
        <button type="button" className="action action--quiet" onClick={() => dialog.current?.close()}>
          {close}
        </button>
      </div>
    </dialog>
  )
}
