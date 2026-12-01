import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './AuthContext'
import { RoleGate } from './RoleGate'
import { CLINICAL_ROLES, REPORT_ROLES } from './roles'
import { setAccessToken, storeRefreshToken } from '../lib/api'
import type { User } from '../lib/types'
import { jsonResponse, stubFetch } from '../test/helpers'
import { makeUser } from '../test/render'

function role(name: string): User['roles'][number] {
  return {
    id: `role-${name}`,
    role: name,
    institution: null,
    institution_name: null,
    department: null,
    department_name: null,
    is_active: true,
  }
}

function renderGate(roles: string[]) {
  return render(
    <MemoryRouter initialEntries={['/guarded']}>
      <AuthProvider>
        <Routes>
          <Route
            path="/guarded"
            element={
              <RoleGate roles={roles}>
                <div data-testid="secret">Workspace</div>
              </RoleGate>
            }
          />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  )
}

function signInWith(roleName: string) {
  storeRefreshToken('refresh-1')
  const fetcher = stubFetch()
  fetcher.on('/users/me/', () => jsonResponse(makeUser({ roles: [role(roleName)] })))
}

describe('RoleGate', () => {
  beforeEach(() => {
    setAccessToken(null)
    storeRefreshToken(null)
  })

  it('shows the access-denied page for a role without clinical access', async () => {
    signInWith('buyer')

    renderGate(CLINICAL_ROLES)

    expect(
      await screen.findByRole('heading', { name: /don't have access/i }),
    ).toBeInTheDocument()
    expect(screen.queryByTestId('secret')).not.toBeInTheDocument()
  })

  it('denies a platform admin on a clinical route', async () => {
    signInWith('platform_admin')

    renderGate(CLINICAL_ROLES)

    expect(
      await screen.findByRole('heading', { name: /don't have access/i }),
    ).toBeInTheDocument()
  })

  it('still lets a platform admin reach the marketplace summary report', async () => {
    signInWith('platform_admin')

    renderGate(REPORT_ROLES)

    expect(await screen.findByTestId('secret')).toBeInTheDocument()
  })

  it('renders the workspace for a clinical role', async () => {
    signInWith('trainee')

    renderGate(CLINICAL_ROLES)

    expect(await screen.findByTestId('secret')).toBeInTheDocument()
  })

  it('lets a buyer reach reporting, which carries marketplace reports', async () => {
    signInWith('buyer')

    renderGate(REPORT_ROLES)

    expect(await screen.findByTestId('secret')).toBeInTheDocument()
  })

  it('denies a role outside the gate', async () => {
    signInWith('independent_surgeon')
    renderGate(['platform_admin'])

    expect(
      await screen.findByRole('heading', { name: /don't have access/i }),
    ).toBeInTheDocument()
  })
})
