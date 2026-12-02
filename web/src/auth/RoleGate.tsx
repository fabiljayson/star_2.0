import type { ReactNode } from 'react'
import { ForbiddenPage } from '../pages/ForbiddenPage'
import { useAuth } from './context'

type RoleGateProps = {
  roles: string[]
  children: ReactNode
}

/**
 * Re-checks a workspace role on the screen itself.
 *
 * Navigation hides sections a user cannot use, but a typed or bookmarked URL
 * would otherwise render an empty page. The server stays the final authority;
 * this only makes the refusal explicit instead of looking like "no data".
 */
export function RoleGate({ roles, children }: RoleGateProps) {
  const { status, hasAnyRole } = useAuth()

  if (status === 'anonymous') {
    return <ForbiddenPage />
  }
  if (status === 'authenticated' && !hasAnyRole(roles)) {
    return <ForbiddenPage />
  }
  return children
}
