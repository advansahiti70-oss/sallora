import { lazy, Suspense, type ComponentType } from 'react'
import Landing from './landing/Landing'

/**
 * The pages for the people who work there. Each is loaded when somebody opens it, so the landing page stays small.
 * /board, /team and /settings show the sign-in to whoever is signed out (people/SignedIn.tsx).
 */
const staffPages: Record<string, ComponentType> = {
  '/board': lazy(() => import('./board/Board')),
  '/team': lazy(() => import('./people/Team')),
  '/settings': lazy(() => import('./people/Settings')),
  '/invite': lazy(() => import('./people/Invite')),
  '/sign-up': lazy(() => import('./people/SignUp')),
}

export default function App() {
  const StaffPage = staffPages[window.location.pathname.replace(/\/+$/, '')]
  if (!StaffPage) return <Landing />
  return (
    <Suspense fallback={<div className="staff" />}>
      <StaffPage />
    </Suspense>
  )
}
