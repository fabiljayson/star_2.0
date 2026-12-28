import { describe, expect, it } from 'vitest'
import {
  anaesthesiaLabel,
  canSearchColleagues,
  emptyMember,
  fieldErrorsFrom,
  postOpPayload,
  EMPTY_POST_OP,
  teamFromParticipants,
  teamPayload,
  validatePostOp,
  validateTeam,
} from './postOp'

describe('post-op helpers', () => {
  it("requires a description only when anaesthesia type is 'other'", () => {
    expect(validatePostOp({ ...EMPTY_POST_OP, anaesthesia_type: 'general' })).toEqual({})
    expect(validatePostOp({ ...EMPTY_POST_OP, anaesthesia_type: 'other' })).toHaveProperty(
      'anaesthesia_type_other',
    )
    expect(
      validatePostOp({ ...EMPTY_POST_OP, anaesthesia_type: 'other', anaesthesia_type_other: 'Hypnosis' }),
    ).toEqual({})
  })

  it("clears a stale 'other' description when another type is chosen", () => {
    expect(
      postOpPayload({ ...EMPTY_POST_OP, anaesthesia_type: 'spinal', anaesthesia_type_other: 'old' })
        .anaesthesia_type_other,
    ).toBe('')
    expect(anaesthesiaLabel('other', 'Hypnosis')).toBe('Other (Hypnosis)')
    expect(anaesthesiaLabel('spinal')).toBe('Spinal anaesthesia')
  })

  it('validates and serialises the team', () => {
    const external = { ...emptyMember('external'), external_name: ' Dr Ngo ', external_title: ' IADE ', role: 'anaesthesia_nurse' as const }
    const star = { ...emptyMember('user'), user: { id: 'u-2', full_name: 'Jane' }, role: 'anaesthetist' as const }
    const missingName = emptyMember('external')
    const missingUser = emptyMember('user')
    const duplicate = { ...star, key: 'dup' }

    const errors = validateTeam([external, star, missingName, missingUser, duplicate])
    expect(Object.keys(errors).sort()).toEqual([missingName.key, missingUser.key, 'dup'].sort())
    expect(validateTeam([external, star])).toEqual({})
    expect(teamPayload([external, star])).toEqual([
      { external_name: 'Dr Ngo', external_title: 'IADE', role: 'anaesthesia_nurse' },
      { user: 'u-2', role: 'anaesthetist' },
    ])
  })

  it('reads existing participants, including external staff', () => {
    const team = teamFromParticipants([
      {
        id: 'p-1',
        user: null,
        user_detail: null,
        external_name: 'Dr Ext',
        external_title: 'Anaesthetist',
        role: 'anaesthetist',
        created_at: '',
      },
    ])
    expect(team[0]).toMatchObject({ kind: 'external', external_name: 'Dr Ext', user: null })
  })

  it('flattens nested DRF errors', () => {
    expect(
      fieldErrorsFrom({ participants: [{}, { external_name: ['Required.'] }], title: ['Too long.'] }),
    ).toEqual({ participants: 'Required.', title: 'Too long.' })
  })

  it('offers colleague search to any active member of the record institution', () => {
    const member = (institution: string | null, is_active = true) => ({
      institution,
      is_active,
    })
    const surgeon = {
      is_platform_admin: false,
      roles: [member('inst-1')],
    }
    expect(canSearchColleagues(surgeon, 'inst-1')).toBe(true)
    // A role at a different institution does not unlock this record's team search.
    expect(canSearchColleagues(surgeon, 'inst-2')).toBe(false)
    expect(canSearchColleagues(surgeon, null)).toBe(false)
    expect(
      canSearchColleagues({ is_platform_admin: false, roles: [member('inst-1', false)] }, 'inst-1'),
    ).toBe(false)
    expect(canSearchColleagues({ is_platform_admin: true, roles: [] }, 'inst-9')).toBe(true)
    expect(canSearchColleagues(null, 'inst-1')).toBe(false)
  })
})
