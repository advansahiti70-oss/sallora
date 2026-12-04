import type { Problem } from '../call'
import type { Messages } from '../i18n/messages'
import { complaint } from './logic'

/** Where a form or a sheet says that something didn't work. Screen readers read it out. */
export function Complaint({ problem, t }: { problem: Problem | null; t: Messages }) {
  return (
    <div role="alert" className="complaint">
      {problem && <p className="notice">{complaint(problem, t)}</p>}
    </div>
  )
}
