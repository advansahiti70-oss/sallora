import { lazy, Suspense, type ComponentType } from 'react'
import Landing from './landing/Landing'

/** The pages for the people who work there. Each is loaded when somebody opens it, so the landing page stays small. */
const staffPages: Record<string, ComponentType> = {
  '/board': lazy(() => import('./board/Board')),
  '/team': lazy(() => import('./people/Team')),
  '/invite': lazy(() => import('./people/Invite')),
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
