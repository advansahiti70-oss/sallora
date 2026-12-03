/** Tells every open board of a venue that something changed. It lives in memory: a board that reconnects gets everything anew. */
export function createLive() {
  const boards = new Map<number, Set<() => void>>()

  return {
    /** Calls `onChange` at every change in this venue, until the returned function is called. */
    listen(venueId: number, onChange: () => void): () => void {
      const listeners = boards.get(venueId) ?? new Set()
      boards.set(venueId, listeners.add(onChange))
      return () => {
        listeners.delete(onChange)
        if (listeners.size === 0) boards.delete(venueId)
      }
    },

    changed(venueId: number): void {
      for (const onChange of boards.get(venueId) ?? []) onChange()
    },

    /** How many boards are open, over all venues. */
    get open(): number {
      return [...boards.values()].reduce((sum, listeners) => sum + listeners.size, 0)
    },
  }
}

export type Live = ReturnType<typeof createLive>
