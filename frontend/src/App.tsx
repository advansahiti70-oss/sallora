import { lazy, Suspense } from 'react'
import Landing from './landing/Landing'

// Loaded only when somebody opens it, so the landing page stays small.
const Board = lazy(() => import('./board/Board'))

/** Two pages so far: the landing page, and the staff's live table board at /board. */
export default function App() {
  const path = window.location.pathname.replace(/\/+$/, '')
  if (path !== '/board') return <Landing />
  return (
    <Suspense fallback={null}>
      <Board />
    </Suspense>
  )
}
