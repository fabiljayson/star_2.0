import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '../../components/Button'
import { apiFetch } from '../../lib/api'
import { emptyMember, PARTICIPANT_ROLES, type TeamMemberDraft } from '../../lib/postOp'
import type { Page, ParticipantRoleValue, UserSummary } from '../../lib/types'

type TeamEditorProps = {
  value: TeamMemberDraft[]
  onChange: (next: TeamMemberDraft[]) => void
  /** Per-row errors keyed by TeamMemberDraft.key. */
  errors?: Record<string, string>
  /** Whether colleague search (/users/colleagues/) is available for this institution. */
  canSearchUsers: boolean
  /** Institution the record belongs to; scopes the colleague lookup. */
  institutionId?: string | null
  /** The record author is tracked separately and never listed as a participant. */
  authorId?: string | null
}

/**
 * Edits the surgical and anaesthesia team sent as nested `participants`.
 * Each row is either a STAR user or an external person (name + title).
 */
export function TeamEditor({
  value,
  onChange,
  errors = {},
  canSearchUsers,
  institutionId,
  authorId,
}: TeamEditorProps) {
  const update = (key: string, patch: Partial<TeamMemberDraft>): void =>
    onChange(value.map((member) => (member.key === key ? { ...member, ...patch } : member)))
  const remove = (key: string): void => onChange(value.filter((member) => member.key !== key))
  const add = (): void => onChange([...value, emptyMember(canSearchUsers ? 'user' : 'external')])

  return (
    <div className="team-editor">
      <p className="field__hint">
        You are recorded as the lead surgeon automatically. Add co-surgeons, assistants and the
        anaesthesia team. People without a STAR account can be added by name and title.
      </p>

      {value.length === 0 ? (
        <p className="field__hint team-editor__empty">No team members added yet.</p>
      ) : (
        <ol className="team-editor__list">
          {value.map((member, index) => (
            <li key={member.key}>
              <TeamMemberRow
                member={member}
                index={index}
                error={errors[member.key]}
                canSearchUsers={canSearchUsers}
                institutionId={institutionId}
                authorId={authorId}
                takenUserIds={value
                  .filter((other) => other.key !== member.key && other.user)
                  .map((other) => other.user!.id)}
                onChange={(patch) => update(member.key, patch)}
                onRemove={() => remove(member.key)}
              />
            </li>
          ))}
        </ol>
      )}

      <Button variant="secondary" className="team-editor__add" onClick={add}>
        + Add team member
      </Button>
    </div>
  )
}

type TeamMemberRowProps = {
  member: TeamMemberDraft
  index: number
  error?: string
  canSearchUsers: boolean
  institutionId?: string | null
  authorId?: string | null
  takenUserIds: string[]
  onChange: (patch: Partial<TeamMemberDraft>) => void
  onRemove: () => void
}

function TeamMemberRow({
  member,
  index,
  error,
  canSearchUsers,
  institutionId,
  authorId,
  takenUserIds,
  onChange,
  onRemove,
}: TeamMemberRowProps) {
  const number = index + 1
  const groupName = `member-kind-${member.key}`
  // A STAR user already on the record stays editable even without directory access.
  const userKindAvailable = canSearchUsers || member.user !== null

  return (
    <fieldset className="team-member" aria-invalid={error ? true : undefined}>
      <legend className="team-member__legend">Team member {number}</legend>

      <div className="team-member__kind" role="radiogroup" aria-label={`Team member ${number} type`}>
        <label className={`segmented ${member.kind === 'user' ? 'is-active' : ''}`}>
          <input
            type="radio"
            name={groupName}
            value="user"
            checked={member.kind === 'user'}
            disabled={!userKindAvailable}
            onChange={() => onChange({ kind: 'user' })}
          />
          STAR user
        </label>
        <label className={`segmented ${member.kind === 'external' ? 'is-active' : ''}`}>
          <input
            type="radio"
            name={groupName}
            value="external"
            checked={member.kind === 'external'}
            onChange={() => onChange({ kind: 'external' })}
          />
          External
        </label>
      </div>

      <div className="form-grid">
        {member.kind === 'user' ? (
          <UserPicker
            member={member}
            number={number}
            authorId={authorId}
            takenUserIds={takenUserIds}
            canSearchUsers={canSearchUsers}
            institutionId={institutionId}
            onPick={(user) => onChange({ user })}
          />
        ) : (
          <>
            <label className="field">
              <span className="field__label">Full name *</span>
              <input
                className="field__control"
                aria-label={`Team member ${number} full name`}
                autoComplete="off"
                value={member.external_name}
                maxLength={150}
                onChange={(event) => onChange({ external_name: event.target.value })}
              />
            </label>
            <label className="field">
              <span className="field__label">Title</span>
              <input
                className="field__control"
                aria-label={`Team member ${number} title`}
                autoComplete="off"
                placeholder="e.g. Dr, IADE, resident"
                value={member.external_title}
                maxLength={150}
                onChange={(event) => onChange({ external_title: event.target.value })}
              />
            </label>
          </>
        )}

        <label className="field">
          <span className="field__label">Role</span>
          <select
            className="field__control"
            aria-label={`Team member ${number} role`}
            value={member.role}
            onChange={(event) => onChange({ role: event.target.value as ParticipantRoleValue })}
          >
            {PARTICIPANT_ROLES.map((role) => (
              <option key={role.value} value={role.value}>
                {role.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}

      <div className="team-member__actions">
        <Button variant="ghost" size="sm" onClick={onRemove} aria-label={`Remove team member ${number}`}>
          Remove
        </Button>
      </div>
    </fieldset>
  )
}

type UserPickerProps = {
  member: TeamMemberDraft
  number: number
  authorId?: string | null
  takenUserIds: string[]
  canSearchUsers: boolean
  institutionId?: string | null
  onPick: (user: TeamMemberDraft['user']) => void
}

function UserPicker({
  member,
  number,
  authorId,
  takenUserIds,
  canSearchUsers,
  institutionId,
  onPick,
}: UserPickerProps) {
  const [search, setSearch] = useState('')
  const term = search.trim()
  const searchQuery = useQuery({
    queryKey: ['colleagues-search', institutionId, term],
    queryFn: () =>
      apiFetch<Page<UserSummary>>(
        `/users/colleagues/?institution=${encodeURIComponent(institutionId ?? '')}&search=${encodeURIComponent(term)}`,
      ),
    enabled:
      canSearchUsers && member.user === null && term.length >= 2 && Boolean(institutionId),
  })

  if (member.user) {
    return (
      <div className="field">
        <span className="field__label">STAR user</span>
        <div className="team-member__picked">
          <span>
            <strong>{member.user.full_name}</strong>
            {member.user.email && <span className="field__hint"> {member.user.email}</span>}
          </span>
          <Button variant="ghost" size="sm" onClick={() => onPick(null)}>
            Change
          </Button>
        </div>
      </div>
    )
  }

  if (!canSearchUsers || !institutionId) {
    return (
      <p className="field__hint">
        Colleague search needs an active STAR role at this institution. Add this person as
        external instead.
      </p>
    )
  }

  const candidates = (searchQuery.data?.results ?? []).filter(
    (candidate) => candidate.id !== authorId && !takenUserIds.includes(candidate.id),
  )

  return (
    <div className="field">
      <label className="field__label" htmlFor={`member-search-${member.key}`}>
        Find a STAR user *
      </label>
      <input
        id={`member-search-${member.key}`}
        className="field__control"
        type="search"
        aria-label={`Team member ${number} search`}
        placeholder="Name or email"
        autoComplete="off"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {searchQuery.isError && (
        <span className="field__error">Could not search the directory.</span>
      )}
      {term.length >= 2 && searchQuery.isSuccess && candidates.length === 0 && (
        <span className="field__hint">No matching user.</span>
      )}
      {candidates.length > 0 && (
        <ul className="team-member__results" aria-label={`Team member ${number} results`}>
          {candidates.slice(0, 6).map((candidate) => (
            <li key={candidate.id}>
              <button
                type="button"
                className="team-member__result"
                onClick={() =>
                  onPick({ id: candidate.id, full_name: candidate.full_name, email: candidate.email })
                }
              >
                <strong>{candidate.full_name}</strong>
                <span className="field__hint">{candidate.email}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
