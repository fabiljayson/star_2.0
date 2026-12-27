import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setAccessToken, storeRefreshToken } from '../../lib/api'
import type { PostOpReport } from '../../lib/types'
import { jsonResponse, stubFetch } from '../../test/helpers'
import { makeProcedure, makeUser, renderPage } from '../../test/render'
import { ProcedurePostOpReportPage } from './ProcedurePostOpReportPage'

const SECTIONS: [string, string, string][] = [
  ['patient_code', 'Code patient', 'Patient code'],
  ['procedure_type', "Type d'intervention", 'Type of procedure'],
  ['indication', 'Indication pré-opératoire et post-opératoire', 'Pre-op and post-op indication'],
  ['surgeons', 'Chirurgiens et aides', 'Surgeons and assistants'],
  ['anaesthesia_team', "Équipe d'anesthésie", 'Anaesthesia team'],
  ['anaesthesia_type', "Type d'anesthésie", 'Type of anaesthesia'],
  ['findings', 'Trouvailles', 'Operative findings'],
  ['steps', 'Gestes', 'Steps performed'],
  ['procedure', 'Procédure opératoire', 'Operative procedure'],
  ['postoperative_treatment', 'Traitement post-opératoire', 'Post-operative treatment'],
]

function makeReport(values: Record<string, string> = {}): PostOpReport {
  return {
    procedure_id: 'proc-1',
    reference: 'STAR-2026-000123',
    status: 'draft',
    version: 3,
    sections: SECTIONS.map(([key, label_fr, label_en]) => ({
      key,
      label_fr,
      label_en,
      value: values[key] ?? '',
    })),
  }
}

const ROUTE = { route: '/logbook/proc-1/report', path: '/logbook/:id/report' }

function session(userId = 'user-1') {
  const fetcher = stubFetch()
  storeRefreshToken('refresh-1')
  fetcher.on('/users/me/', () => jsonResponse(makeUser({ id: userId })))
  return fetcher
}

describe('ProcedurePostOpReportPage', () => {
  beforeEach(() => {
    setAccessToken(null)
    storeRefreshToken(null)
  })

  it('renders the ten sections in order, with multi-line values and empty markers', async () => {
    const fetcher = session()
    fetcher.on('/post-op-report/', () =>
      jsonResponse(
        makeReport({
          patient_code: 'PAT-0042',
          surgeons: 'Demo Surgeon — chirurgien principal\nDr Ext (Resident) — Assistant',
          anaesthesia_type: 'Other (Hypnosedation)',
        }),
      ),
    )
    fetcher.on('/procedures/proc-1/', () => jsonResponse(makeProcedure()))

    renderPage(<ProcedurePostOpReportPage />, ROUTE)

    const list = await screen.findByRole('list')
    const items = within(list).getAllByRole('listitem')
    expect(items).toHaveLength(10)
    expect(items.map((item) => item.getAttribute('data-section'))).toEqual(
      SECTIONS.map(([key]) => key),
    )
    expect(within(items[0]).getByText('Patient code')).toBeInTheDocument()
    expect(within(items[0]).getByText('Code patient')).toBeInTheDocument()
    expect(within(items[0]).getByText('PAT-0042')).toBeInTheDocument()
    expect(within(items[3]).getByText(/Dr Ext \(Resident\) — Assistant/)).toHaveClass('prewrap')
    expect(within(items[5]).getByText('Other (Hypnosedation)')).toBeInTheDocument()
    expect(within(items[6]).getByText('Not recorded')).toBeInTheDocument()
  })

  it('downloads the PDF with auth and the server filename', async () => {
    const user = userEvent.setup()
    const fetcher = session()
    fetcher.on('/post-op-report/pdf/', () =>
      new Response('%PDF-1.4', {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': 'attachment; filename="post-op-report-STAR-2026-000123.pdf"',
        },
      }),
    )
    fetcher.on('/post-op-report/', () => jsonResponse(makeReport()))
    fetcher.on('/procedures/proc-1/', () => jsonResponse(makeProcedure()))
    URL.createObjectURL = vi.fn(() => 'blob:pdf') as unknown as typeof URL.createObjectURL
    URL.revokeObjectURL = vi.fn() as unknown as typeof URL.revokeObjectURL
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    setAccessToken('access-1')

    renderPage(<ProcedurePostOpReportPage />, ROUTE)
    await user.click(await screen.findByRole('button', { name: 'Download PDF' }))

    await waitFor(() => expect(click).toHaveBeenCalledTimes(1))
    const pdfCall = fetcher.calls.find((call) => call.url.endsWith('/procedures/proc-1/post-op-report/pdf/'))
    expect(pdfCall).toBeDefined()
    const pdfHeaders = (pdfCall?.init?.headers ?? {}) as Record<string, string>
    expect(pdfHeaders.Authorization).toBe('Bearer access-1')
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe(
      'post-op-report-STAR-2026-000123.pdf',
    )
  })

  it('shows a readable error when the PDF download fails', async () => {
    const user = userEvent.setup()
    const fetcher = session()
    fetcher.on('/post-op-report/pdf/', () => new Response('', { status: 403 }))
    fetcher.on('/post-op-report/', () => jsonResponse(makeReport()))
    fetcher.on('/procedures/proc-1/', () => jsonResponse(makeProcedure()))

    renderPage(<ProcedurePostOpReportPage />, ROUTE)
    await user.click(await screen.findByRole('button', { name: 'Download PDF' }))
    expect(await screen.findByText('You do not have access to this file.')).toBeInTheDocument()
  })

  it('shows the edit link only to the author of an editable record', async () => {
    const fetcher = session('someone-else')
    fetcher.on('/post-op-report/', () => jsonResponse(makeReport()))
    fetcher.on('/procedures/proc-1/', () => jsonResponse(makeProcedure({ author: 'user-1' })))
    renderPage(<ProcedurePostOpReportPage />, ROUTE)
    expect(await screen.findByRole('button', { name: 'Download PDF' })).toBeInTheDocument()
    await waitFor(() =>
      expect(fetcher.calls.some((call) => call.url.endsWith('/procedures/proc-1/'))).toBe(true),
    )
    expect(screen.queryByRole('link', { name: 'Edit report' })).not.toBeInTheDocument()
  })

  it('links the author to the editor', async () => {
    const fetcher = session('user-1')
    fetcher.on('/post-op-report/', () => jsonResponse(makeReport()))
    fetcher.on('/procedures/proc-1/', () => jsonResponse(makeProcedure({ author: 'user-1' })))
    renderPage(<ProcedurePostOpReportPage />, ROUTE)
    const link = await screen.findByRole('link', { name: 'Edit report' })
    expect(link).toHaveAttribute('href', '/logbook/proc-1?edit=1')
  })

  it('does not disclose foreign records (404)', async () => {
    const fetcher = session()
    fetcher.on('/post-op-report/', () =>
      jsonResponse({ error: { code: 'not_found', message: 'Not found.' } }, 404),
    )
    renderPage(<ProcedurePostOpReportPage />, ROUTE)
    expect(await screen.findByText('Report not found')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Download PDF' })).not.toBeInTheDocument()
  })
})
