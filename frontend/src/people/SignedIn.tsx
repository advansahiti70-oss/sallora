import type { Me } from '@sallora/backend/contract'
import { useCallback, useEffect, useState, type ComponentType } from 'react'
import { keepAsking } from '../call'
import { OneMoment } from './OneMoment'
import { SignIn } from './SignIn'

/** What a page behind the sign-in gets: who is there, and what to call when they no longer are. */
export type SignedInPage = { me: Me; onSignedOut: () => void }

/** Shows a page to people who are signed in, and the sign-in to everybody else. The back end checks every call again. */
export function SignedIn({ page: Page }: { page: ComponentType<SignedInPage> }) {
  const [me, setMe] = useState<Me | null>() // undefined: we don't know yet
  const [lost, setLost] = useState(false)
  const signedOut = useCallback(() => setMe(null), [])

  useEffect(
    () =>
      keepAsking<Me | null>(
        (answer) => {
          if (answer.ok) setMe(answer.data)
          setLost(!answer.ok)
        },
        'GET',
        '/api/me',
      ),
    [],
  )

  if (me) return <Page me={me} onSignedOut={signedOut} />
  if (me === null) return <SignIn onSignedIn={setMe} />
  return <OneMoment lost={lost} />
}
