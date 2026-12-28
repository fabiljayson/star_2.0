import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { setAccessToken, storeRefreshToken } from '../../lib/api'
import { jsonResponse, stubFetch } from '../../test/helpers'
import { makeProcedure, makeUser, renderPage } from '../../test/render'
import { ProcedureDetailPage } from './ProcedureDetailPage'

type Fetcher = ReturnType<typeof stubFetch>

function registerSession(fetcher: Fetcher, user: ReturnType<typeof makeUser>): void {
  storeRefreshToken('refresh-1')
  fetcher.on('/users/me/', () => jsonResponse(user))
}

const surgeon = makeUser({
  id: 'user-1',
  full_name: 'Demo Surgeon',
  roles: [
    {
      id: 'role-11',
      role: 'supervisor',
      institution: 'inst-1',
      institution_name: 'Demo Hospital',
      department: null,
      department_name: null,
      is_active: true,
    },
  ],
})

const examiner = makeUser({
  id: 'user-42',
  full_name: 'Demo Examiner',
  roles: [
    {
      id: 'role-14',
      role: 'examiner',
      institution: 'inst-1',
      institution_name: 'Demo Hospital',
      department: null,
      department_name: null,
      is_active: true,
    },
  ],
})

describe('ProcedureDetailPage', () => {
  beforeEach(() => {
    setAccessToken(null)
    storeRefreshToken(null)
  })

  it('hides foreign records behind a 404 without leaking details (scenario C)', async () => {
    const fetcher = stubFetch()
    registerSession(fetcher, surgeon)
    fetcher.on('/procedures/proc-1/', () =>
      jsonResponse({ error: { code: 'not_found', message: 'Not found.' } }, 404),
    )

    renderPage(<ProcedureDetailPage />, { route: '/logbook/proc-1', path: '/logbook/:id' })

    expect(await screen.findByText('Record not found')).toBeInTheDocument()
    expect(screen.queryByText('STAR-2026-000123')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Submit for review' })).not.toBeInTheDocument()
  })

  it('lets the author submit a draft for review (scenario A)', async () => {
    const user = userEvent.setup()
    const fetcher = stubFetch()
    registerSession(fetcher, surgeon)
    fetcher.on('/procedures/proc-1/submit/', () =>
      jsonResponse(makeProcedure({ status: 'submitted', submitted_at: '2026-10-18T11:00:00Z' })),
    )
    fetcher.on('/procedures/proc-1/attachments/', () => jsonResponse([]))
    fetcher.on('/procedures/proc-1/reviews/', () => jsonResponse([]))
    fetcher.on('/procedures/proc-1/versions/', () => jsonResponse([]))
    let detailCalls = 0
    fetcher.on('/procedures/proc-1/', () => {
      detailCalls += 1
      return jsonResponse(
        detailCalls > 1
          ? makeProcedure({ status: 'submitted' })
          : makeProcedure(),
      )
    })

    renderPage(<ProcedureDetailPage />, { route: '/logbook/proc-1', path: '/logbook/:id' })

    await user.click(await screen.findByRole('button', { name: 'Submit for review' }))

    await waitFor(() =>
      expect(
        fetcher.calls.some((call) => call.url.includes('/procedures/proc-1/submit/')),
      ).toBe(true),
    )
    await waitFor(() => expect(screen.getAllByText('Submitted')).toHaveLength(2))
    expect(screen.queryByRole('button', { name: 'Submit for review' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit record' })).not.toBeInTheDocument()
  })

  it('requires a reason before requesting a correction (scenario B)', async () => {
    const user = userEvent.setup()
    const fetcher = stubFetch()
    registerSession(fetcher, examiner)
    fetcher.on('/procedures/proc-1/attachments/', () => jsonResponse([]))
    fetcher.on('/procedures/proc-1/reviews/', () => jsonResponse([]))
    fetcher.on('/procedures/proc-1/versions/', () => jsonResponse([]))
    fetcher.on('/procedures/proc-1/', () =>
      jsonResponse(makeProcedure({ status: 'submitted', author: 'user-1' })),
    )

    renderPage(<ProcedureDetailPage />, { route: '/logbook/proc-1', path: '/logbook/:id' })

    await user.click(await screen.findByRole('button', { name: 'Request correction' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(
      await screen.findByText('A reason is required when a record is not approved.'),
    ).toBeInTheDocument()
    expect(
      fetcher.calls.some((call) => call.url.includes('/reviews/') && call.init?.method === 'POST'),
    ).toBe(false)

    await user.type(screen.getByLabelText('Reason (required)'), 'Add the postoperative note.')
    await user.click(screen.getByRole('button', { name: 'Confirm' }))

    await waitFor(() =>
      expect(
        fetcher.calls.some(
          (call) =>
            call.url.includes('/reviews/') &&
            call.init?.method === 'POST' &&
            String(call.init.body).includes('request_correction') &&
            String(call.init.body).includes('postoperative note'),
        ),
      ).toBe(true),
    )
  })

  it('reports transcription failure and keeps the draft usable (scenario H)', async () => {
    const user = userEvent.setup()
    const fetcher = stubFetch()
    registerSession(fetcher, surgeon)
    fetcher.on('/procedures/proc-1/transcribe/', () =>
      jsonResponse(
        {
          error: {
            code: 'transcription_unavailable',
            message: 'Transcription provider is unavailable right now.',
          },
        },
        503,
      ),
    )
    fetcher.on('/procedures/proc-1/attachments/', () => jsonResponse([]))
    fetcher.on('/procedures/proc-1/reviews/', () => jsonResponse([]))
    fetcher.on('/procedures/proc-1/versions/', () => jsonResponse([]))
    fetcher.on('/procedures/proc-1/', () => jsonResponse(makeProcedure()))

    renderPage(<ProcedureDetailPage />, { route: '/logbook/proc-1', path: '/logbook/:id' })

    const fileInput = await screen.findByLabelText('Audio file')
    const audio = new File(['fake-bytes'], 'dictation.wav', { type: 'audio/wav' })
    await user.upload(fileInput, audio)
    await user.click(screen.getByRole('button', { name: 'Generate transcript' }))

    expect(
      await screen.findByText(/Transcription provider is unavailable right now\./),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/keep writing the summary manually/i),
    ).toBeInTheDocument()
    // The draft is still displayed and editable.
    expect(screen.getByText('Uneventful procedure.')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Edit record' }),
    ).toBeInTheDocument()
  })

  it('shows and edits the pre- and postoperative indications separately', async () => {
    const user = userEvent.setup()
    const fetcher = stubFetch()
    registerSession(fetcher, surgeon)
    fetcher.on('/procedures/proc-1/attachments/', () => jsonResponse([]))
    fetcher.on('/procedures/proc-1/reviews/', () => jsonResponse([]))
    fetcher.on('/procedures/proc-1/versions/', () => jsonResponse([]))
    fetcher.on('/procedures/proc-1/', () =>
      jsonResponse(
        makeProcedure({
          indication_preop: 'Biliary colic',
          indication_postop: 'Chronic cholecystitis confirmed',
        }),
      ),
    )

    renderPage(<ProcedureDetailPage />, { route: '/logbook/proc-1', path: '/logbook/:id' })

    expect(await screen.findByText('Biliary colic')).toBeInTheDocument()
    expect(screen.getByText('Chronic cholecystitis confirmed')).toBeInTheDocument()
    expect(screen.getByText('Preoperative indication')).toBeInTheDocument()
    expect(screen.getByText('Postoperative indication')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Edit record' }))
    const postop = screen.getByLabelText('Postoperative indication')
    expect(screen.getByLabelText('Preoperative indication')).toHaveValue('Biliary colic')
    await user.clear(postop)
    await user.type(postop, 'Acute cholecystitis')
    await user.click(screen.getByRole('button', { name: /save/i }))

    await waitFor(() => {
      const patch = fetcher.calls.find(
        (call) => call.url.includes('/procedures/proc-1/') && call.init?.method === 'PATCH',
      )
      expect(patch).toBeDefined()
      const body = JSON.parse(String(patch?.init?.body))
      expect(body.indication_preop).toBe('Biliary colic')
      expect(body.indication_postop).toBe('Acute cholecystitis')
      expect(body).not.toHaveProperty('indication')
    })
  })

  it('shows the full team (incl. external staff) and links to the post-op report', async () => {
    const fetcher = stubFetch()
    registerSession(fetcher, examiner)
    fetcher.on('/procedures/proc-1/attachments/', () => jsonResponse([]))
    fetcher.on('/procedures/proc-1/reviews/', () => jsonResponse([]))
    fetcher.on('/procedures/proc-1/versions/', () => jsonResponse([]))
    fetcher.on('/procedures/proc-1/', () =>
      jsonResponse(
        makeProcedure({
          status: 'submitted',
          anaesthesia_type: 'other',
          anaesthesia_type_other: 'Hypnosedation',
          participants: [
            {
              id: 'p-1',
              user: null,
              user_detail: null,
              external_name: 'Dr Ext',
              external_title: 'Visiting anaesthetist',
              role: 'anaesthetist',
              created_at: '',
            },
          ],
        }),
      ),
    )

    renderPage(<ProcedureDetailPage />, { route: '/logbook/proc-1', path: '/logbook/:id' })

    expect(await screen.findByText('Dr Ext')).toBeInTheDocument()
    expect(screen.getByText('Visiting anaesthetist')).toBeInTheDocument()
    expect(screen.getByText('External')).toBeInTheDocument()
    expect(screen.getByText('Other (Hypnosedation)')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Post-op report' })).toHaveAttribute(
      'href',
      '/logbook/proc-1/report',
    )
    // Not the author: no edit controls.
    expect(screen.queryByRole('button', { name: 'Edit record' })).not.toBeInTheDocument()
  })

  it('edits post-op fields and sends the nested team only when it changed', async () => {
    const user = userEvent.setup()
    const fetcher = stubFetch()
    registerSession(fetcher, surgeon)
    fetcher.on('/procedures/proc-1/attachments/', () => jsonResponse([]))
    fetcher.on('/procedures/proc-1/reviews/', () => jsonResponse([]))
    fetcher.on('/procedures/proc-1/versions/', () => jsonResponse([]))
    const existing = {
      id: 'p-1',
      user: null,
      user_detail: null,
      external_name: 'Dr Ext',
      external_title: 'Resident',
      role: 'assistant' as const,
      created_at: '',
    }
    fetcher.on('/procedures/proc-1/', () =>
      jsonResponse(makeProcedure({ participants: [existing] })),
    )

    renderPage(<ProcedureDetailPage />, { route: '/logbook/proc-1', path: '/logbook/:id' })

    // First save: change findings only, team untouched -> no participants key.
    await user.click(await screen.findByRole('button', { name: 'Edit record' }))
    await user.type(screen.getByLabelText(/^Operative findings/), 'Gangrenous gallbladder')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(fetcher.calls.filter((call) => call.init?.method === 'PATCH')).toHaveLength(1),
    )
    const first = JSON.parse(
      String(fetcher.calls.find((call) => call.init?.method === 'PATCH')?.init?.body),
    )
    expect(first.operative_findings).toBe('Gangrenous gallbladder')
    expect(first).not.toHaveProperty('participants')

    // Second save: add an anaesthesia nurse -> whole team sent. The surgeon
    // is a member of the record's institution, so new rows start as STAR
    // users; switch this one to an external person first.
    await user.click(await screen.findByRole('button', { name: 'Edit record' }))
    await user.click(screen.getByRole('button', { name: '+ Add team member' }))
    const externalRadios = screen.getAllByRole('radio', { name: 'External' })
    await user.click(externalRadios[externalRadios.length - 1])
    await user.type(screen.getByLabelText('Team member 2 full name'), 'Nurse Awa')
    await user.selectOptions(screen.getByLabelText('Team member 2 role'), 'anaesthesia_nurse')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(fetcher.calls.filter((call) => call.init?.method === 'PATCH')).toHaveLength(2),
    )
    const second = JSON.parse(
      String(fetcher.calls.filter((call) => call.init?.method === 'PATCH')[1].init?.body),
    )
    expect(second.participants).toEqual([
      { external_name: 'Dr Ext', external_title: 'Resident', role: 'assistant' },
      { external_name: 'Nurse Awa', external_title: '', role: 'anaesthesia_nurse' },
    ])
  })

  it('opens the editor from the report page link (?edit=1) for the author', async () => {
    const fetcher = stubFetch()
    registerSession(fetcher, surgeon)
    fetcher.on('/procedures/proc-1/attachments/', () => jsonResponse([]))
    fetcher.on('/procedures/proc-1/reviews/', () => jsonResponse([]))
    fetcher.on('/procedures/proc-1/versions/', () => jsonResponse([]))
    fetcher.on('/procedures/proc-1/', () => jsonResponse(makeProcedure()))

    renderPage(<ProcedureDetailPage />, { route: '/logbook/proc-1?edit=1', path: '/logbook/:id' })

    expect(await screen.findByRole('button', { name: 'Save changes' })).toBeInTheDocument()
    expect(screen.getByLabelText(/^Anaesthesia type/)).toBeInTheDocument()
  })
})
