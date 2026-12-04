import { useEffect, useRef } from 'react'

/** Just after the buttons have moved, a finger can land on the wrong one: a colleague was faster, or it was a double tap. */
const HOLD_STILL_MS = 700

/** Says whether the buttons have stood still long enough to trust a tap. They move when `layout` changes. */
export function useHoldsStill(layout: string): () => boolean {
  const movedAt = useRef(0)
  useEffect(() => {
    movedAt.current = performance.now()
  }, [layout])
  return () => performance.now() - movedAt.current > HOLD_STILL_MS
}
