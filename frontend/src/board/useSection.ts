import { useState } from 'react'

const STORAGE_KEY = 'sallora.section'

function remembered(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null // storage can be blocked (private mode)
  }
}

/** The section this waiter looks at, e.g. "Terrace". Null is the whole venue. The phone remembers it. */
export function useSection(sections: string[]) {
  const [chosen, setChosen] = useState(remembered)

  const chooseSection = (name: string | null) => {
    setChosen(name)
    try {
      if (name === null) localStorage.removeItem(STORAGE_KEY)
      else localStorage.setItem(STORAGE_KEY, name)
    } catch {
      // Not remembered; the board still shows it.
    }
  }

  // A section that was renamed or removed must not leave the waiter with an empty board.
  return { section: chosen !== null && sections.includes(chosen) ? chosen : null, chooseSection }
}
