import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import { Badge } from '../../components/Badge'
import { Button } from '../../components/Button'
import { ErrorState } from '../../components/ErrorState'
import { Spinner } from '../../components/Spinner'
import { ApiError, apiFetch } from '../../lib/api'
import { downloadFile } from '../../lib/download'
import { formatDateTime } from '../../lib/format'
import { statusMeta } from '../../lib/status'
import type { PostOpReport, SurgicalProcedure } from '../../lib/types'

const EDITABLE_STATUSES = new Set(['draft', 'returned', 'approved'])

export function ProcedurePostOpReportPage() {
  const { id = '' } = useParams()
  const { user } = useAuth()
  const [downloading, setDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState<string | null>(null)

  const reportQuery = useQuery({
    queryKey: ['post-op-report', id],
    queryFn: () => apiFetch<PostOpReport>(`/procedures/${id}/post-op-report/`),
    enabled: Boolean(id),
  })
  // Header details and the author check; the report alone does not carry them.
  const procedureQuery = useQuery({
    queryKey: ['procedure', id],
    queryFn: () => apiFetch<SurgicalProcedure>(`/procedures/${id}/`),
    enabled: Boolean(id) && reportQuery.isSuccess,
  })

  async function onDownload(): Promise<void> {
    if (!reportQuery.data) return
    setDownloading(true)
    setDownloadError(null)
    try {
      await downloadFile(
        `/procedures/${id}/post-op-report/pdf/`,
        `post-op-report-${reportQuery.data.reference}.pdf`,
        { preferServerFilename: true },
      )
    } catch (error) {
      setDownloadError(
        error instanceof ApiError ? error.message : 'Could not download the PDF. Please retry.',
      )
    } finally {
      setDownloading(false)
    }
  }

  if (reportQuery.isPending) {
    return (
      <div className="page-loading" role="status">
        <Spinner size="md" label="Loading report…" />
      </div>
    )
  }

  if (reportQuery.isError) {
    const error = reportQuery.error
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
      // Same rule as the record page: never disclose whether a foreign record exists.
      return (
        <div className="page">
          <div className="state-block state-block--error" role="alert">
            <h3 className="state-block__title">
              {error.status === 404 ? 'Report not found' : 'Access denied'}
            </h3>
            <p className="state-block__message">
              {error.status === 404
                ? 'This record does not exist, or it belongs to an institution outside your access.'
                : 'You do not have permission to view this post-operative report.'}
            </p>
            <Link to="/logbook" className="btn btn--secondary btn--sm">
              Back to logbook
            </Link>
          </div>
        </div>
      )
    }
    return (
      <ErrorState
        message={error instanceof ApiError ? error.message : 'Could not load the report.'}
        onRetry={() => void reportQuery.refetch()}
      />
    )
  }

  const report = reportQuery.data
  const procedure = procedureQuery.data
  const meta = statusMeta('procedure', report.status)
  const canEdit = Boolean(
    procedure && user?.id === procedure.author && EDITABLE_STATUSES.has(procedure.status),
  )

  return (
    <div className="page post-op-report">
      <header className="page__header">
        <div>
          <Link to={`/logbook/${id}`} className="page__backlink">
            ← Record
          </Link>
          <h1 className="page__title">Post-operative report</h1>
          <p className="page__subtitle">
            {report.reference}
            {procedure ? ` · ${procedure.procedure_name}` : ''}
            {procedure ? ` · ${formatDateTime(procedure.procedure_date)}` : ''}
          </p>
        </div>
        <div className="badge-row">
          <Badge tone={meta.tone}>{meta.label}</Badge>
          <Badge tone="neutral">v{report.version}</Badge>
        </div>
      </header>

      <div className="badge-row detail-actions post-op-report__actions">
        <Button loading={downloading} onClick={() => void onDownload()}>
          Download PDF
        </Button>
        {canEdit && (
          <Link to={`/logbook/${id}?edit=1`} className="btn btn--secondary">
            Edit report
          </Link>
        )}
      </div>

      {downloadError && (
        <p className="form-alert" role="alert">
          {downloadError}
        </p>
      )}

      <ol className="post-op-report__sections">
        {report.sections.map((section, index) => (
          <li key={section.key} className="card post-op-section" data-section={section.key}>
            <div className="card__body">
              <h2 className="post-op-section__title">
                <span className="post-op-section__number">{index + 1}.</span> {section.label_en}
              </h2>
              <p className="post-op-section__subtitle" lang="fr">
                {section.label_fr}
              </p>
              {section.value.trim() ? (
                <p className="post-op-section__value prewrap">{section.value}</p>
              ) : (
                <p className="post-op-section__value field__hint">Not recorded</p>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}
