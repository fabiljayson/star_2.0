import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { Badge } from '../components/Badge'
import { Button } from '../components/Button'
import { Card } from '../components/Card'
import { ErrorState } from '../components/ErrorState'
import { MfaEnrollmentCard } from '../components/MfaEnrollmentCard'
import { Spinner } from '../components/Spinner'
import { TextField } from '../components/TextField'
import { ApiError, apiFetch } from '../lib/api'
import { roleLabel } from '../lib/roles'
import type { User } from '../lib/types'

export function AccountPage() {
  const { user, logout, logoutAll, refreshUser } = useAuth()
  const navigate = useNavigate()
  const [profileError, setProfileError] = useState<string | null>(null)
  const [profileSaved, setProfileSaved] = useState(false)
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [passwordSaved, setPasswordSaved] = useState(false)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  const query = useQuery({
    queryKey: ['me'],
    queryFn: () => apiFetch<User>('/users/me/'),
    initialData: user ?? undefined,
  })

  const account = query.data ?? user

  useEffect(() => {
    if (!account) return
    setFirstName(account.first_name ?? '')
    setLastName(account.last_name ?? '')
  }, [account?.id])

  const profileMutation = useMutation({
    mutationFn: () =>
      apiFetch<User>('/users/me/', {
        method: 'PATCH',
        body: { first_name: firstName, last_name: lastName },
      }),
    onSuccess: async () => {
      setProfileError(null)
      setProfileSaved(true)
      await refreshUser()
      await query.refetch()
    },
    onError: (error) => {
      setProfileSaved(false)
      setProfileError(error instanceof Error ? error.message : 'Could not save profile.')
    },
  })

  const passwordMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ message: string }>('/auth/password/change/', {
        method: 'POST',
        body: { current_password: currentPassword, new_password: newPassword },
      }),
    onSuccess: async () => {
      setPasswordError(null)
      setPasswordSaved(true)
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      await logout()
      navigate('/login', { replace: true })
    },
    onError: (error) => {
      setPasswordSaved(false)
      if (error instanceof ApiError && typeof error.details === 'object' && error.details) {
        const details = error.details as Record<string, unknown>
        const first = Object.values(details)[0]
        setPasswordError(Array.isArray(first) ? String(first[0]) : String(first))
      } else {
        setPasswordError(error instanceof Error ? error.message : 'Could not change password.')
      }
    },
  })

  async function onSignOut(): Promise<void> {
    await logout()
    navigate('/login', { replace: true })
  }

  async function onSignOutEverywhere(): Promise<void> {
    await logoutAll()
    navigate('/login', { replace: true })
  }

  async function onMfaChanged(): Promise<void> {
    await refreshUser()
    await query.refetch()
  }

  function onSaveProfile(event: FormEvent): void {
    event.preventDefault()
    setProfileSaved(false)
    setProfileError(null)
    profileMutation.mutate()
  }

  function onChangePassword(event: FormEvent): void {
    event.preventDefault()
    setPasswordSaved(false)
    setPasswordError(null)
    if (!currentPassword || !newPassword) {
      setPasswordError('Enter your current password and a new password.')
      return
    }
    if (newPassword.length < 8) {
      setPasswordError('Use at least 8 characters for the new password.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('The new passwords do not match.')
      return
    }
    passwordMutation.mutate()
  }

  if (query.isPending && !account) {
    return (
      <div className="page-loading" role="status">
        <Spinner size="md" label="Loading your accountâ€¦" />
      </div>
    )
  }

  if (query.isError && !account) {
    return (
      <ErrorState
        message={
          query.error instanceof Error
            ? query.error.message
            : 'Could not load your account.'
        }
        onRetry={() => void query.refetch()}
      />
    )
  }

  if (!account) return null

  const activeRoles = account.roles.filter((assignment) => assignment.is_active)

  return (
    <div className="page">
      <header className="page__header">
        <div>
          <h1 className="page__title">Account</h1>
          <p className="page__subtitle">Profile, roles and session controls.</p>
        </div>
        <div className="badge-row">
          <Badge tone={account.is_verified ? 'success' : 'warning'}>
            {account.is_verified ? 'Email verified' : 'Email unverified'}
          </Badge>
          <Badge tone={account.mfa_enabled ? 'success' : 'neutral'}>
            {account.mfa_enabled ? 'Two-factor on' : 'Two-factor off'}
          </Badge>
        </div>
      </header>

      {account.is_platform_admin && !account.mfa_enabled && (
        <p className="form-alert" role="alert">
          Two-factor authentication is required for platform administrator
          actions. Set it up below before using the admin workspace.
        </p>
      )}

      <div className="account-grid">
        <Card title="Profile">
          <form className="form" onSubmit={onSaveProfile} noValidate>
            {profileError && <p className="form-alert" role="alert">{profileError}</p>}
            {profileSaved && <p className="form-alert form-alert--success" role="status">Profile saved.</p>}
            <TextField
              label="First name"
              name="first_name"
              value={firstName}
              onChange={(event) => setFirstName(event.target.value)}
              autoComplete="given-name"
            />
            <TextField
              label="Last name"
              name="last_name"
              value={lastName}
              onChange={(event) => setLastName(event.target.value)}
              autoComplete="family-name"
            />
            <dl className="definition-list">
              <dt>Email</dt>
              <dd>{account.email}</dd>
              <dt>Member since</dt>
              <dd>{new Date(account.created_at).toLocaleDateString()}</dd>
            </dl>
            <div className="badge-row">
              <Button type="submit" loading={profileMutation.isPending}>
                Save profile
              </Button>
              {query.isFetching && (
                <span className="field__hint"><Spinner size="sm" /> Refreshing...</span>
              )}
            </div>
          </form>
        </Card>

        <Card title="Roles">
          {activeRoles.length === 0 ? (
            <p className="field__hint">
              No active roles yet. Institution administrators assign roles.
            </p>
          ) : (
            <ul className="role-list">
              {activeRoles.map((assignment) => (
                <li key={assignment.id}>
                  <span className="badge-row">
                    <Badge tone="info">{roleLabel(assignment.role)}</Badge>
                  </span>
                  <span className="role-list__org">
                    {[
                      assignment.institution_name,
                      assignment.department_name,
                    ]
                      .filter(Boolean)
                      .join(' Â· ') || 'Independent'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Password">
          <form className="form" onSubmit={onChangePassword} noValidate>
            {passwordError && <p className="form-alert" role="alert">{passwordError}</p>}
            {passwordSaved && <p className="form-alert form-alert--success" role="status">Password changed.</p>}
            <TextField
              label="Current password"
              name="current_password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
            <TextField
              label="New password"
              name="new_password"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              hint="At least 8 characters."
            />
            <TextField
              label="Confirm new password"
              name="confirm_new_password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
            <div className="badge-row">
              <Button type="submit" variant="secondary" loading={passwordMutation.isPending}>
                Change password
              </Button>
            </div>
            <p className="field__hint">Changing your password signs you out everywhere for safety.</p>
          </form>
        </Card>

        <div id="two-factor">
          <MfaEnrollmentCard
            enabled={account.mfa_enabled}
            required={account.is_platform_admin}
            onChanged={onMfaChanged}
          />
        </div>

        <Card title="Consents & privacy">
          <p className="field__hint">
            Review what you accepted, withdraw a consent or open a privacy
            request.
          </p>
          <Link to="/account/consents" className="btn btn--secondary btn--sm">
            Consents &amp; privacy
          </Link>
        </Card>

        <Card title="Session">
          <p className="field__hint">
            Signing out everywhere invalidates every device, including this one.
          </p>
          <div className="badge-row">
            <Button variant="secondary" onClick={() => void onSignOut()}>
              Sign out
            </Button>
            <Button variant="danger" onClick={() => void onSignOutEverywhere()}>
              Sign out everywhere
            </Button>
          </div>
        </Card>
      </div>
    </div>
  )
}

