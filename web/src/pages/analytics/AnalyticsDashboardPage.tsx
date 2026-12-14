import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import { Badge } from '../../components/Badge'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { ErrorState } from '../../components/ErrorState'
import { Spinner } from '../../components/Spinner'
import { ApiError, apiFetch } from '../../lib/api'
import { downloadFile } from '../../lib/download'
import { formatDate } from '../../lib/format'
import type { ReportJob, SurgeonAnalytics } from '../../lib/types'

type ViewMode = 'overview' | 'by_surgeon' | 'by_procedure'

function toIsoDate(value: Date): string {
  return value.toISOString().slice(0, 10)
}

function defaultDates() {
  const end = new Date()
  const start = new Date()
  start.setDate(end.getDate() - 29)
  return { dateFrom: toIsoDate(start), dateTo: toIsoDate(end) }
}

function percentLabel(value: number): string {
  return `${value.toFixed(1)}%`
}

function barWidth(value: number, max: number): string {
  if (max <= 0) return '0%'
  return `${Math.max(4, (value / max) * 100)}%`
}

export function AnalyticsDashboardPage() {
  const { hasAnyRole } = useAuth()
  const queryClient = useQueryClient()
  const defaults = useMemo(() => defaultDates(), [])
  const [view, setView] = useState<ViewMode>('overview')
  const [dateFrom, setDateFrom] = useState(defaults.dateFrom)
  const [dateTo, setDateTo] = useState(defaults.dateTo)
  const [surgeon, setSurgeon] = useState('')
  const [department, setDepartment] = useState('')
  const [procedureName, setProcedureName] = useState('')
  const [search, setSearch] = useState('')
  const [applied, setApplied] = useState({ ...defaults, surgeon: '', department: '', procedureName: '', q: '' })
  const [actionError, setActionError] = useState<string | null>(null)
  const [flagTarget, setFlagTarget] = useState<string | null>(null)
  const [flagReason, setFlagReason] = useState('')
  const [resolveTarget, setResolveTarget] = useState<string | null>(null)
  const [resolveNote, setResolveNote] = useState('')
  const [exportFormat, setExportFormat] = useState<'pdf' | 'csv'>('pdf')

  const canUse = hasAnyRole([
    'independent_surgeon',
    'trainee',
    'supervisor',
    'examiner',
    'department_manager',
    'institution_admin',
  ])

  const query = useQuery({
    queryKey: ['surgeon-analytics', applied, view],
    queryFn: () => {
      const params = new URLSearchParams()
      params.set('date_from', applied.dateFrom)
      params.set('date_to', applied.dateTo)
      params.set('view', view)
      if (applied.surgeon) params.set('surgeon', applied.surgeon)
      if (applied.department) params.set('department', applied.department)
      if (applied.procedureName) params.set('procedure_name', applied.procedureName)
      if (applied.q) params.set('q', applied.q)
      return apiFetch<SurgeonAnalytics>(`/analytics/surgeon/?${params.toString()}`)
    },
    enabled: canUse,
  })

  const flagMutation = useMutation({
    mutationFn: (payload: { id: string; reason: string }) =>
      apiFetch(`/analytics/cases/${payload.id}/flag/`, { method: 'POST', body: { reason: payload.reason } }),
    onSuccess: async () => {
      setFlagReason('')
      setFlagTarget(null)
      setActionError(null)
      await queryClient.invalidateQueries({ queryKey: ['surgeon-analytics'] })
    },
    onError: (error) => setActionError(error instanceof Error ? error.message : 'Could not flag case.'),
  })

  const resolveMutation = useMutation({
    mutationFn: (payload: { id: string; resolution: string }) =>
      apiFetch(`/analytics/cases/${payload.id}/resolve/`, { method: 'POST', body: { resolution: payload.resolution } }),
    onSuccess: async () => {
      setResolveNote('')
      setResolveTarget(null)
      setActionError(null)
      await queryClient.invalidateQueries({ queryKey: ['surgeon-analytics'] })
    },
    onError: (error) => setActionError(error instanceof Error ? error.message : 'Could not resolve case.'),
  })

  const exportMutation = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = {
        report_type: 'individual_logbook',
        format: exportFormat,
        parameters: {
          date_from: applied.dateFrom,
          date_to: applied.dateTo,
          ...(applied.surgeon ? { target_user: applied.surgeon } : {}),
        },
      }
      if (query.data?.scope.institution_id) body.institution = query.data.scope.institution_id
      return apiFetch<ReportJob>('/reports/', { method: 'POST', body })
    },
    onSuccess: async (job) => {
      setActionError(null)
      if (job.download_url) {
        await downloadFile(job.download_url.replace('/api/v1', ''), job.artifact_name ?? `report.${job.format}`)
      }
    },
    onError: (error) => {
      if (error instanceof ApiError) setActionError(error.message)
      else setActionError(error instanceof Error ? error.message : 'Could not export report.')
    },
  })

  if (!canUse) {
    return <EmptyState title="Analytics not available" message="Surgical analytics are available to clinical and institutional roles." />
  }

  function onApply(event: FormEvent) {
    event.preventDefault()
    setApplied({ dateFrom, dateTo, surgeon, department, procedureName, q: search })
  }

  const data = query.data
  const maxVolume = Math.max(1, ...(data?.volume_by_date.map((p) => p.total) ?? [1]))
  const visibleCases = (data?.recent_cases ?? []).filter((row) => {
    if (!applied.q) return true
    const q = applied.q.toLowerCase()
    return [row.reference, row.procedure, row.surgeon].some((v) => v.toLowerCase().includes(q))
  })

  return (
    <div className="page">
      <header className="page__header">
        <div>
          <h1 className="page__title">Surgical analytics</h1>
          <p className="page__subtitle">
            Monitor case volume, quality flags, and best-practice adoption within your permitted scope.
          </p>
        </div>
        <div className="badge-row">
          <label className="field" style={{ minWidth: 120 }}>
            <span className="field__label">Export</span>
            <select className="field__control" value={exportFormat} onChange={(e) => setExportFormat(e.target.value as 'pdf' | 'csv')}>
              <option value="pdf">PDF</option>
              <option value="csv">CSV</option>
            </select>
          </label>
          <Button variant="secondary" size="sm" onClick={() => exportMutation.mutate()} loading={exportMutation.isPending} disabled={!data}>
            Download report
          </Button>
          <Link to="/reports" className="btn btn--ghost btn--sm">Reports</Link>
        </div>
      </header>

      <Card title="Filters">
        <form className="form" onSubmit={onApply}>
          <div className="form-grid">
            <label className="field">
              <span className="field__label">Surgeon</span>
              <select className="field__control" value={surgeon} onChange={(e) => setSurgeon(e.target.value)}>
                <option value="">All in scope</option>
                {(data?.selectors.surgeons ?? []).map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field__label">Department</span>
              <select className="field__control" value={department} onChange={(e) => setDepartment(e.target.value)}>
                <option value="">All departments</option>
                {(data?.selectors.departments ?? []).map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field__label">Procedure type</span>
              <select className="field__control" value={procedureName} onChange={(e) => setProcedureName(e.target.value)}>
                <option value="">All procedures</option>
                {(data?.selectors.procedure_types ?? []).map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field__label">Search</span>
              <input className="field__control" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Reference, procedure, surgeon" />
            </label>
            <label className="field">
              <span className="field__label">From</span>
              <input className="field__control" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
            </label>
            <label className="field">
              <span className="field__label">To</span>
              <input className="field__control" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
            </label>
          </div>
          <div className="badge-row">
            <Button type="submit">Apply filters</Button>
            <Badge tone="info">{data?.scope.label ?? 'Loading scope…'}</Badge>
            <Badge tone="neutral">{data?.scope.level ?? 'scope'}</Badge>
          </div>
        </form>
      </Card>

      {actionError && <p className="form-alert" role="alert">{actionError}</p>}

      {query.isPending ? (
        <div className="page-loading" role="status"><Spinner size="md" /><span>Loading analytics…</span></div>
      ) : query.isError ? (
        <ErrorState message={query.error instanceof Error ? query.error.message : 'Could not load analytics.'} onRetry={() => void query.refetch()} />
      ) : !data ? null : (
        <>
          <section className="stat-grid" aria-label="Case volume summary">
            <div className="stat-card glass"><span className="stat-card__label">Total cases</span><span className="stat-card__value">{data.summary.total_cases}</span><span className="stat-card__hint">Recorded in selected period</span></div>
            <div className="stat-card glass"><span className="stat-card__label">Including unrecorded</span><span className="stat-card__value">{data.case_volume.including_unrecorded}</span><span className="stat-card__hint">{data.summary.unrecorded_note ?? 'Recorded + known unrecorded'}</span></div>
            <div className="stat-card glass"><span className="stat-card__label">Flagged cases</span><span className="stat-card__value">{data.summary.flagged_cases}</span><span className="stat-card__hint">{percentLabel(data.summary.flagged_percent)} of cases</span></div>
            <div className="stat-card glass"><span className="stat-card__label">Approved</span><span className="stat-card__value">{data.summary.approved_cases}</span><span className="stat-card__hint">{percentLabel(data.summary.completion_percent)} completion</span></div>
          </section>

          <div className="badge-row" role="tablist" aria-label="Analytics view">
            <Button variant={view === 'overview' ? 'primary' : 'ghost'} size="sm" onClick={() => setView('overview')}>Overview</Button>
            <Button variant={view === 'by_surgeon' ? 'primary' : 'ghost'} size="sm" onClick={() => setView('by_surgeon')}>By surgeon</Button>
            <Button variant={view === 'by_procedure' ? 'primary' : 'ghost'} size="sm" onClick={() => setView('by_procedure')}>By procedure type</Button>
          </div>          {view === 'overview' && (
            <div className="account-grid">
              <Card title="Case volume">
                <div className="analytics-bars">
                  {data.case_volume.distribution.map((row) => (
                    <div key={row.label} className="analytics-bar-row">
                      <div className="analytics-bar-row__meta">
                        <span>{row.label}</span>
                        <strong>{row.count} ({percentLabel(row.percent)})</strong>
                      </div>
                      <div className="analytics-bar-track" aria-hidden="true">
                        <div className={`analytics-bar-fill ${row.label.toLowerCase().includes('flagged') ? 'is-warning' : ''}`} style={{ width: barWidth(row.count, data.case_volume.total || 1) }} />
                      </div>
                    </div>
                  ))}
                </div>
                <p className="field__hint">{data.summary.comparative_note}</p>
              </Card>

              <Card title="Case volume by date">
                {data.volume_by_date.length === 0 ? <EmptyState title="No cases" message="No records in the selected period." /> : (
                  <div className="analytics-chart" aria-label="Case volume by date chart">
                    {data.volume_by_date.map((point) => (
                      <div key={point.date} className="analytics-chart__col">
                        <div className="analytics-chart__stack" title={`${formatDate(point.date)}: ${point.total} cases`}>
                          <div className="analytics-chart__seg is-flagged" style={{ height: `${(point.flagged / maxVolume) * 100}%` }} />
                          <div className="analytics-chart__seg is-normal" style={{ height: `${(point.normal / maxVolume) * 100}%` }} />
                        </div>
                        <span className="analytics-chart__label">{point.date.slice(5)}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="badge-row"><Badge tone="success">Normal</Badge><Badge tone="warning">Flagged</Badge></div>
              </Card>
            </div>
          )}

          {view === 'overview' && (
            <Card title="Surgical procedure distribution">
              {data.procedure_distribution.length === 0 ? <EmptyState title="No procedures" message="No procedure data for this scope." /> : (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead><tr><th>Procedure</th><th className="num">Cases</th><th className="num">% of total</th><th className="num">Flagged</th></tr></thead>
                    <tbody>
                      {data.procedure_distribution.map((row) => (
                        <tr key={row.procedure}>
                          <td>{row.procedure}</td>
                          <td className="num">{row.cases}</td>
                          <td className="num">{percentLabel(row.percent)}</td>
                          <td className="num">{row.flagged} ({percentLabel(row.flagged_percent)})</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {view === 'overview' && (
            <Card title="Surgical practice adoption">
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead><tr><th>Practice</th><th className="num">Adoption</th><th className="num">Department avg</th><th className="num">Trend</th><th>Explore</th></tr></thead>
                  <tbody>
                    {data.practice_adoption.map((row) => (
                      <tr key={row.practice}>
                        <td>{row.practice}</td>
                        <td className="num">{percentLabel(row.adoption_percent)}</td>
                        <td className="num">{percentLabel(row.department_average_percent)}</td>
                        <td className="num">{row.historical_trend > 0 ? '+' : ''}{row.historical_trend.toFixed(1)} pts</td>
                        <td><Link className="btn btn--ghost btn--sm" to={row.explore_url}>Explore</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="field__hint">Explore opens the logbook filtered to records matching the selected practice signal.</p>
            </Card>
          )}

          {view === 'overview' && (
            <div className="account-grid">
              <Card title="Case mix / complexity">
                {(data.case_mix?.length ?? 0) > 0 ? (
                  <div className="analytics-bars">
                    {data.case_mix!.map((row) => (
                      <div key={row.label} className="analytics-bar-row">
                        <div className="analytics-bar-row__meta"><span>{row.label}</span><strong>{row.count} ({percentLabel(row.percent)})</strong></div>
                        <div className="analytics-bar-track" aria-hidden="true"><div className="analytics-bar-fill" style={{ width: barWidth(row.count, data.case_volume.total || 1) }} /></div>
                      </div>
                    ))}
                  </div>
                ) : <p className="field__hint">No case-mix data in the selected period.</p>}
                {(data.complexity_profile?.length ?? 0) > 0 && (
                  <div className="data-table-wrap" style={{ marginTop: 12 }}>
                    <table className="data-table"><thead><tr><th>Complexity/experience signal</th><th className="num">Count</th><th className="num">%</th></tr></thead>
                      <tbody>{data.complexity_profile!.map((row) => (<tr key={row.label}><td>{row.label}</td><td className="num">{row.count}</td><td className="num">{percentLabel(row.percent)}</td></tr>))}</tbody>
                    </table>
                  </div>
                )}
              </Card>

              <Card title="Experience & comparison">
                {data.experience_profile && (
                  <ul className="role-list">
                    <li><strong>Unique procedures</strong><span className="field__hint">{data.experience_profile.unique_procedures}</span></li>
                    <li><strong>Active operating days</strong><span className="field__hint">{data.experience_profile.active_days}</span></li>
                    <li><strong>Avg cases / active day</strong><span className="field__hint">{data.experience_profile.average_cases_per_active_day.toFixed(2)}</span></li>
                    <li><strong>Latest case</strong><span className="field__hint">{data.experience_profile.latest_case_date ? formatDate(data.experience_profile.latest_case_date) : '-'}</span></li>
                  </ul>
                )}
                {data.comparison && (
                  <div className="data-table-wrap" style={{ marginTop: 12 }}>
                    <table className="data-table"><thead><tr><th>Metric</th><th className="num">{data.comparison.scope_label}</th><th className="num">{data.comparison.comparison_label}</th></tr></thead>
                      <tbody>{data.comparison.metrics.map((m) => (<tr key={m.label}><td>{m.label}</td><td className="num">{typeof m.scope_value === 'number' && m.label.includes('%') ? percentLabel(m.scope_value) : m.scope_value}</td><td className="num">{typeof m.comparison_value === 'number' && m.label.includes('%') ? percentLabel(m.comparison_value) : m.comparison_value}</td></tr>))}</tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>
          )}          {view === 'by_surgeon' && (
            <Card title="Surgeon comparison">
              {data.by_surgeon.length === 0 ? <EmptyState title="No surgeons" message="No surgeon data in scope." /> : (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead><tr><th>Surgeon</th><th>Role</th><th className="num">Cases</th><th className="num">Flagged</th><th className="num">Completion</th><th className="num">Avg/month</th><th className="num">Assessments</th><th>Latest level</th></tr></thead>
                    <tbody>
                      {data.by_surgeon.map((row) => (
                        <tr key={row.surgeon_id}>
                          <td>{row.surgeon_name}</td>
                          <td>{row.role}</td>
                          <td className="num">{row.total_cases}</td>
                          <td className="num">{row.flagged_cases} ({percentLabel(row.flagged_percent)})</td>
                          <td className="num">{percentLabel(row.completion_percent)}</td>
                          <td className="num">{row.average_cases_per_month.toFixed(1)}</td>
                          <td className="num">{row.assessments_approved ?? 0}/{row.assessments_total ?? 0}</td>
                          <td>{row.latest_overall_level ?? '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {(data.trainee_vs_supervisor?.length ?? 0) > 0 && (
                <div className="data-table-wrap" style={{ marginTop: 16 }}>
                  <table className="data-table">
                    <thead><tr><th>Group</th><th className="num">Members</th><th className="num">Cases</th><th className="num">Flagged</th><th className="num">Completion</th><th className="num">Avg/member</th></tr></thead>
                    <tbody>
                      {data.trainee_vs_supervisor?.map((row) => (
                        <tr key={row.group}>
                          <td>{row.group}</td>
                          <td className="num">{row.members}</td>
                          <td className="num">{row.total_cases}</td>
                          <td className="num">{percentLabel(row.flagged_percent)}</td>
                          <td className="num">{percentLabel(row.completion_percent)}</td>
                          <td className="num">{row.avg_cases_per_member.toFixed(1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {(data.competency_progression?.length ?? 0) > 0 && (
                <div style={{ marginTop: 16 }}>
                  <h3 className="card__title">Competency progression</h3>
                  <div className="data-table-wrap">
                    <table className="data-table">
                      <thead><tr><th>Surgeon</th><th>Latest level</th><th>Competencies</th></tr></thead>
                      <tbody>
                        {data.competency_progression?.map((row) => (
                          <tr key={row.surgeon_id}>
                            <td>{row.surgeon_name}</td>
                            <td>{row.latest_overall_level ?? '-'}</td>
                            <td>{row.items.map((i) => `${i.competency}: ${i.overall_level ?? i.status}`).join(' • ')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
              {(data.supervisor_evaluations?.length ?? 0) > 0 && (
                <div style={{ marginTop: 16 }}>
                  <h3 className="card__title">Supervisor evaluations / feedback</h3>
                  <div className="data-table-wrap">
                    <table className="data-table">
                      <thead><tr><th>Date</th><th>Trainee</th><th>Assessor</th><th>Competency</th><th>Level</th><th>Feedback</th></tr></thead>
                      <tbody>
                        {data.supervisor_evaluations?.map((row) => (
                          <tr key={row.id}>
                            <td>{formatDate(row.date)}</td>
                            <td>{row.trainee ?? '-'}</td>
                            <td>{row.assessor ?? '-'}</td>
                            <td>{row.competency}</td>
                            <td>{row.overall_level || row.status}</td>
                            <td>{row.feedback || row.decision_reason || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </Card>
          )}

          {view === 'by_procedure' && (
            <Card title="Procedure type comparison">
              {data.by_procedure_type.length === 0 ? <EmptyState title="No procedures" message="No procedure data in scope." /> : (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead><tr><th>Procedure type</th><th>Category</th><th className="num">Cases</th><th className="num">Flagged</th></tr></thead>
                    <tbody>
                      {data.by_procedure_type.map((row) => (
                        <tr key={`${row.procedure}-${row.category}`}>
                          <td>{row.procedure}</td>
                          <td>{row.category}</td>
                          <td className="num">{row.total_cases}</td>
                          <td className="num">{row.flagged_cases} ({percentLabel(row.flagged_percent)})</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          <Card title="Cases in scope">
            {visibleCases.length === 0 ? <EmptyState title="No matching cases" message="Try widening filters or search." /> : (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead><tr><th>Reference</th><th>Date</th><th>Procedure</th><th>Surgeon</th><th>Status</th><th>Action</th></tr></thead>
                  <tbody>
                    {visibleCases.map((row) => (
                      <tr key={row.id}>
                        <td><Link to={`/logbook/${row.id}`}>{row.reference}</Link></td>
                        <td>{formatDate(row.date)}</td>
                        <td>{row.procedure}</td>
                        <td>{row.surgeon}</td>
                        <td>{row.is_flagged ? <Badge tone="warning">Flagged</Badge> : <Badge tone="success">Normal</Badge>}</td>
                        <td>
                          {data.access.can_flag_cases ? (
                            row.is_flagged ? (
                              <Button size="sm" variant="secondary" onClick={() => { setResolveTarget(row.id); setFlagTarget(null) }}>Resolve</Button>
                            ) : (
                              <Button size="sm" variant="ghost" onClick={() => { setFlagTarget(row.id); setResolveTarget(null) }}>Flag</Button>
                            )
                          ) : <span className="field__hint">View only</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {flagTarget && (
              <form className="form" onSubmit={(e) => { e.preventDefault(); if (flagReason.trim()) flagMutation.mutate({ id: flagTarget, reason: flagReason.trim() }) }}>
                <label className="field">
                  <span className="field__label">Flag reason</span>
                  <textarea className="field__control field__control--area" rows={3} value={flagReason} onChange={(e) => setFlagReason(e.target.value)} placeholder="Why is this case flagged?" />
                </label>
                <div className="badge-row">
                  <Button type="submit" loading={flagMutation.isPending}>Flag case</Button>
                  <Button variant="ghost" type="button" onClick={() => setFlagTarget(null)}>Cancel</Button>
                </div>
              </form>
            )}

            {resolveTarget && (
              <form className="form" onSubmit={(e) => { e.preventDefault(); if (resolveNote.trim()) resolveMutation.mutate({ id: resolveTarget, resolution: resolveNote.trim() }) }}>
                <label className="field">
                  <span className="field__label">Resolution note</span>
                  <textarea className="field__control field__control--area" rows={3} value={resolveNote} onChange={(e) => setResolveNote(e.target.value)} placeholder="How was the flagged case resolved?" />
                </label>
                <div className="badge-row">
                  <Button type="submit" loading={resolveMutation.isPending}>Resolve case</Button>
                  <Button variant="ghost" type="button" onClick={() => setResolveTarget(null)}>Cancel</Button>
                </div>
              </form>
            )}
          </Card>

          {data.access.can_view_flagged_resolution && data.flagged_cases.length > 0 && (
            <Card title="Flagged case investigation">
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead><tr><th>Reference</th><th>Date</th><th>Procedure</th><th>Reason</th><th>Resolution</th></tr></thead>
                  <tbody>
                    {data.flagged_cases.map((row) => (
                      <tr key={row.id}>
                        <td><Link to={`/logbook/${row.id}`}>{row.reference}</Link></td>
                        <td>{formatDate(row.date)}</td>
                        <td>{row.procedure}</td>
                        <td>{row.reason || '—'}</td>
                        <td>{row.resolution || <Badge tone="warning">Open</Badge>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  )
}

