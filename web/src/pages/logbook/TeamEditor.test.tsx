import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import type { TeamMemberDraft } from '../../lib/postOp'
import { setAccessToken } from '../../lib/api'
import { jsonResponse, stubFetch } from '../../test/helpers'
import { createTestQueryClient } from '../../test/render'
import { TeamEditor } from './TeamEditor'

function Harness({
  canSearchUsers,
  institutionId = 'inst-1',
  initial = [],
  onState,
}: {
  canSearchUsers: boolean
  institutionId?: string | null
  initial?: TeamMemberDraft[]
  onState: (team: TeamMemberDraft[]) => void
}) {
  const [team, setTeam] = useState<TeamMemberDraft[]>(initial)
  return (
    <TeamEditor
      value={team}
      onChange={(next) => {
        setTeam(next)
        onState(next)
      }}
      canSearchUsers={canSearchUsers}
      institutionId={institutionId}
      authorId="author-1"
    />
  )
}

function renderEditor(props: {
  canSearchUsers: boolean
  institutionId?: string | null
  initial?: TeamMemberDraft[]
}) {
  const state: { team: TeamMemberDraft[] } = { team: props.initial ?? [] }
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <Harness {...props} onState={(team) => (state.team = team)} />
    </QueryClientProvider>,
  )
  return state
}

describe('TeamEditor', () => {
  it('adds an external member with name, title and role, then removes it', async () => {
    const user = userEvent.setup()
    const state = renderEditor({ canSearchUsers: false })

    await user.click(screen.getByRole('button', { name: '+ Add team member' }))
    // Without directory access new rows start as external people.
    expect(screen.getByRole('radio', { name: 'STAR user' })).toBeDisabled()
    await user.type(screen.getByLabelText('Team member 1 full name'), 'Dr Mbarga')
    await user.type(screen.getByLabelText('Team member 1 title'), 'IADE')
    await user.selectOptions(screen.getByLabelText('Team member 1 role'), 'anaesthesia_nurse')

    expect(state.team).toHaveLength(1)
    expect(state.team[0]).toMatchObject({
      kind: 'external',
      external_name: 'Dr Mbarga',
      external_title: 'IADE',
      role: 'anaesthesia_nurse',
    })

    await user.click(screen.getByRole('button', { name: 'Remove team member 1' }))
    expect(state.team).toHaveLength(0)
    expect(screen.getByText('No team members added yet.')).toBeInTheDocument()
  })

  it('searches the STAR directory and picks a user, hiding the author', async () => {
    const user = userEvent.setup()
    setAccessToken('access-1')
    const fetcher = stubFetch()
    fetcher.on('/users/colleagues/', () =>
      jsonResponse({
        count: 2,
        next: null,
        previous: null,
        results: [
          { id: 'author-1', full_name: 'The Author', email: 'a@x.test' },
          { id: 'u-7', full_name: 'Awa Anaesthetist', email: 'awa@x.test' },
        ],
      }),
    )
    const state = renderEditor({ canSearchUsers: true })

    await user.click(screen.getByRole('button', { name: '+ Add team member' }))
    await user.type(screen.getByLabelText('Team member 1 search'), 'aw')
    const pick = await screen.findByRole('button', { name: /Awa Anaesthetist/ })
    expect(screen.queryByRole('button', { name: /The Author/ })).not.toBeInTheDocument()
    await user.click(pick)
    await user.selectOptions(screen.getByLabelText('Team member 1 role'), 'anaesthetist')

    expect(state.team[0]).toMatchObject({
      kind: 'user',
      user: { id: 'u-7', full_name: 'Awa Anaesthetist' },
      role: 'anaesthetist',
    })
    expect(screen.getByRole('button', { name: 'Change' })).toBeInTheDocument()
    setAccessToken(null)
  })

  it('switches a row between STAR user and external', async () => {
    const user = userEvent.setup()
    const state = renderEditor({ canSearchUsers: true })
    await user.click(screen.getByRole('button', { name: '+ Add team member' }))
    expect(state.team[0].kind).toBe('user')
    await user.click(screen.getByRole('radio', { name: 'External' }))
    expect(state.team[0].kind).toBe('external')
    expect(screen.getByLabelText('Team member 1 full name')).toBeInTheDocument()
  })
})
