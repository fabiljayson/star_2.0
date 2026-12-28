import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { setAccessToken, storeRefreshToken } from '../../lib/api'
import { jsonResponse, stubFetch } from '../../test/helpers'
import { makeProcedure, makeUser, renderPage } from '../../test/render'
import { ProcedureCreatePage } from './ProcedureCreatePage'

const page = <T,>(results: T[]) => ({ count: results.length, next: null, previous: null, results })

function setup() {
  const fetcher = stubFetch()
  storeRefreshToken('refresh-1')
  fetcher.on('/users/me/', () => jsonResponse(makeUser({ id: 'user-1' })))
  fetcher.on('/institutions/', () =>
    jsonResponse(page([{ id: 'inst-1', name: 'Demo Hospital' }])),
  )
  fetcher.on('/specialties/', () => jsonResponse(page([])))
  fetcher.on('/patients/references/', () => jsonResponse(page([])))
  fetcher.on('/departments/', () => jsonResponse(page([])))
  return fetcher
}

async function fillRequired(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('option', { name: 'Demo Hospital' })
  await user.selectOptions(screen.getByLabelText(/^Institution/), 'inst-1')
  await user.type(screen.getByLabelText('Procedure name *'), 'Appendicectomy')
}

describe('ProcedureCreatePage (post-op report fields)', () => {
  beforeEach(() => {
    setAccessToken(null)
    storeRefreshToken(null)
  })

  it('sends every post-op field and the nested team on create', async () => {
    const user = userEvent.setup()
    const fetcher = setup()
    let body: Record<string, unknown> | null = null
    fetcher.on('/procedures/', (_url, init) => {
      body = JSON.parse(String(init?.body))
      return jsonResponse(makeProcedure({ id: 'proc-9' }), 201)
    })

    renderPage(<ProcedureCreatePage />, {
      route: '/logbook/new',
    })
    await fillRequired(user)

    await user.selectOptions(screen.getByLabelText(/^Anaesthesia type/), 'other')
    await user.type(screen.getByLabelText(/^Describe the anaesthesia/), 'Hypnosedation')
    const longNote = 'Step. '.repeat(2000) // well past any old 2,000-char limit
    await user.click(screen.getByLabelText(/^Operative procedure/))
    await user.paste(longNote)
    await user.type(screen.getByLabelText(/^Operative findings/), 'Inflamed appendix')
    await user.type(screen.getByLabelText(/^Steps performed/), 'McBurney incision')
    await user.type(screen.getByLabelText(/^Post-operative treatment/), 'Paracetamol 1 g')
    await user.type(screen.getByLabelText(/^Preoperative indication/), 'Acute appendicitis')

    await user.click(screen.getByRole('button', { name: '+ Add team member' }))
    await user.type(screen.getByLabelText('Team member 1 full name'), 'Dr Ext')
    await user.type(screen.getByLabelText('Team member 1 title'), 'Anaesthetist')
    await user.selectOptions(screen.getByLabelText('Team member 1 role'), 'anaesthetist')

    await user.click(screen.getByRole('button', { name: 'Create draft' }))

    await waitFor(() => expect(body).not.toBeNull())
    expect(body).toMatchObject({
      institution: 'inst-1',
      procedure_name: 'Appendicectomy',
      anaesthesia_type: 'other',
      anaesthesia_type_other: 'Hypnosedation',
      operative_findings: 'Inflamed appendix',
      steps_performed: 'McBurney incision',
      postoperative: 'Paracetamol 1 g',
      indication_preop: 'Acute appendicitis',
      participants: [
        { external_name: 'Dr Ext', external_title: 'Anaesthetist', role: 'anaesthetist' },
      ],
    })
    expect((body as unknown as { procedure_performed: string }).procedure_performed).toHaveLength(
      longNote.length,
    )
  })

  it("blocks submit until 'other' anaesthesia is described and team rows are complete", async () => {
    const user = userEvent.setup()
    const fetcher = setup()
    renderPage(<ProcedureCreatePage />, { route: '/logbook/new' })
    await fillRequired(user)

    await user.selectOptions(screen.getByLabelText(/^Anaesthesia type/), 'other')
    await user.click(screen.getByRole('button', { name: '+ Add team member' }))
    await user.click(screen.getByRole('button', { name: 'Create draft' }))

    expect(
      await screen.findByText("Describe the anaesthesia type when 'Other' is selected."),
    ).toBeInTheDocument()
    expect(screen.getByText('Enter the name of the external team member.')).toBeInTheDocument()
    expect(fetcher.calls.some((call) => call.init?.method === 'POST')).toBe(false)
  })

  it('hides the description field unless anaesthesia type is other, and omits an empty team', async () => {
    const user = userEvent.setup()
    const fetcher = setup()
    let body: Record<string, unknown> | null = null
    fetcher.on('/procedures/', (_url, init) => {
      body = JSON.parse(String(init?.body))
      return jsonResponse(makeProcedure(), 201)
    })
    renderPage(<ProcedureCreatePage />, { route: '/logbook/new' })
    await fillRequired(user)

    expect(screen.queryByLabelText(/^Describe the anaesthesia/)).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText(/^Anaesthesia type/), 'spinal')
    expect(screen.queryByLabelText(/^Describe the anaesthesia/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Create draft' }))

    await waitFor(() => expect(body).not.toBeNull())
    expect(body).toMatchObject({ anaesthesia_type: 'spinal', anaesthesia_type_other: '' })
    expect(body).not.toHaveProperty('participants')
  })
})
