import type {
  AnaesthesiaTypeValue,
  ParticipantRoleValue,
  ParticipantWrite,
  ProcedureParticipant,
} from './types'

// ── Post-operative report: shared constants and helpers ──

/** Mirrors backend `AnaesthesiaType` (apps/logbook/models.py). */
export const ANAESTHESIA_TYPES: { value: Exclude<AnaesthesiaTypeValue, ''>; label: string }[] = [
  { value: 'general', label: 'General anaesthesia' },
  { value: 'spinal', label: 'Spinal anaesthesia' },
  { value: 'epidural', label: 'Epidural anaesthesia' },
  { value: 'regional_block', label: 'Regional block' },
  { value: 'local', label: 'Local anaesthesia' },
  { value: 'sedation', label: 'Sedation' },
  { value: 'combined', label: 'Combined anaesthesia' },
  { value: 'other', label: 'Other' },
]

/** Mirrors backend `ParticipantRole` (apps/logbook/models.py). */
export const PARTICIPANT_ROLES: { value: ParticipantRoleValue; label: string }[] = [
  { value: 'primary_operator', label: 'Surgeon' },
  { value: 'assistant', label: 'Assistant' },
  { value: 'anaesthetist', label: 'Anaesthetist' },
  { value: 'anaesthesia_nurse', label: 'Anaesthesia nurse' },
  { value: 'observer', label: 'Observer' },
]

export function roleLabel(role: string): string {
  return PARTICIPANT_ROLES.find((item) => item.value === role)?.label ?? role.replaceAll('_', ' ')
}

export function anaesthesiaLabel(value: string, other = ''): string {
  if (!value) return ''
  const label = ANAESTHESIA_TYPES.find((item) => item.value === value)?.label ?? value
  return value === 'other' && other.trim() ? `${label} (${other.trim()})` : label
}

/** The post-op fields edited together on create and edit. */
export type PostOpFormValues = {
  indication_preop: string
  indication_postop: string
  anaesthesia_type: AnaesthesiaTypeValue
  anaesthesia_type_other: string
  operative_findings: string
  steps_performed: string
  procedure_performed: string
  postoperative: string
}

export const EMPTY_POST_OP: PostOpFormValues = {
  indication_preop: '',
  indication_postop: '',
  anaesthesia_type: '',
  anaesthesia_type_other: '',
  operative_findings: '',
  steps_performed: '',
  procedure_performed: '',
  postoperative: '',
}

/** Client-side check mirroring the backend rule: 'other' needs a description. */
export function validatePostOp(values: PostOpFormValues): Record<string, string> {
  const errors: Record<string, string> = {}
  if (values.anaesthesia_type === 'other' && !values.anaesthesia_type_other.trim()) {
    errors.anaesthesia_type_other = "Describe the anaesthesia type when 'Other' is selected."
  }
  return errors
}

/** Payload for the post-op fields; the 'other' description is cleared unless needed. */
export function postOpPayload(values: PostOpFormValues): PostOpFormValues {
  return {
    ...values,
    anaesthesia_type_other:
      values.anaesthesia_type === 'other' ? values.anaesthesia_type_other.trim() : '',
  }
}

// ── Team (nested participants) ──

export type TeamMemberDraft = {
  key: string
  kind: 'user' | 'external'
  user: { id: string; full_name: string; email?: string } | null
  external_name: string
  external_title: string
  role: ParticipantRoleValue
}

let draftCounter = 0
export function newDraftKey(): string {
  draftCounter += 1
  return `member-${draftCounter}`
}

export function emptyMember(kind: TeamMemberDraft['kind'] = 'external'): TeamMemberDraft {
  return {
    key: newDraftKey(),
    kind,
    user: null,
    external_name: '',
    external_title: '',
    role: 'assistant',
  }
}

export function teamFromParticipants(participants: ProcedureParticipant[]): TeamMemberDraft[] {
  return participants.map((participant) => ({
    key: participant.id || newDraftKey(),
    kind: participant.user ? 'user' : 'external',
    user: participant.user
      ? {
          id: participant.user,
          full_name: participant.user_detail?.full_name ?? 'STAR user',
          email: participant.user_detail?.email,
        }
      : null,
    external_name: participant.external_name ?? '',
    external_title: participant.external_title ?? '',
    role: participant.role,
  }))
}

/** Per-row errors keyed by draft key; empty when the team can be sent. */
export function validateTeam(team: TeamMemberDraft[]): Record<string, string> {
  const errors: Record<string, string> = {}
  const seen = new Set<string>()
  for (const member of team) {
    if (member.kind === 'user') {
      if (!member.user) {
        errors[member.key] = 'Pick a STAR user, or switch to an external person.'
      } else if (seen.has(member.user.id)) {
        errors[member.key] = 'This person is already in the team.'
      } else {
        seen.add(member.user.id)
      }
    } else if (!member.external_name.trim()) {
      errors[member.key] = 'Enter the name of the external team member.'
    }
  }
  return errors
}

export function teamPayload(team: TeamMemberDraft[]): ParticipantWrite[] {
  return team.map((member) =>
    member.kind === 'user' && member.user
      ? { user: member.user.id, role: member.role }
      : {
          external_name: member.external_name.trim(),
          external_title: member.external_title.trim(),
          role: member.role,
        },
  )
}

/** First human-readable string inside a DRF error value (strings, lists, nested dicts). */
export function firstErrorMessage(value: unknown): string | null {
  if (value == null) return null
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = firstErrorMessage(item)
      if (found) return found
    }
    return null
  }
  if (typeof value === 'object') {
    for (const item of Object.values(value as Record<string, unknown>)) {
      const found = firstErrorMessage(item)
      if (found) return found
    }
    return null
  }
  return String(value)
}

/** Map a DRF validation `details` object to one message per field. */
export function fieldErrorsFrom(details: unknown): Record<string, string> {
  const mapped: Record<string, string> = {}
  if (!details || typeof details !== 'object' || Array.isArray(details)) return mapped
  for (const [key, value] of Object.entries(details as Record<string, unknown>)) {
    const message = firstErrorMessage(value)
    if (message) mapped[key] = message
  }
  return mapped
}

/**
 * Mirrors the backend colleague lookup (`/users/colleagues/`): any active
 * member of the record's institution — and platform admins — may search it.
 */
export function canSearchColleagues(
  user:
    | { is_platform_admin: boolean; roles: { institution: string | null; is_active: boolean }[] }
    | null
    | undefined,
  institutionId: string | null | undefined,
): boolean {
  if (!user || !institutionId) return false
  return (
    user.is_platform_admin ||
    user.roles.some((assignment) => assignment.is_active && assignment.institution === institutionId)
  )
}
