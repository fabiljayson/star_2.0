import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { Badge } from '../components/Badge'
import { Card } from '../components/Card'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { Spinner } from '../components/Spinner'
import { apiFetch } from '../lib/api'
import { formatDate, formatDateTime, formatMoney } from '../lib/format'
import { roleLabel } from '../lib/roles'
import { statusMeta } from '../lib/status'
import type {
  Assessment,
  AuditEvent,
  Institution,
  Notification,
  Order,
  Page,
  Product,
  SubscriptionStatusPayload,
  SurgicalProcedure,
  TrainingPlacement,
} from '../lib/types'

function StatCard({ label, value, hint, to }: { label: string; value: number | string; hint?: string; to: string }) {
  return (
    <Link to={to} className="stat-card glass">
      <span className="stat-card__label">{label}</span>
      <span className="stat-card__value">{value}</span>
      {hint && <span className="stat-card__hint">{hint}</span>}
    </Link>
  )
}

function RoleAction({ to, label, hint }: { to: string; label: string; hint: string }) {
  return (
    <Link to={to} className="record-inline">
      <span>
        <strong>{label}</strong>
        <span className="field__hint">{hint}</span>
      </span>
      <span aria-hidden="true">→</span>
    </Link>
  )
}

export function DashboardPage() {
  const { user, hasRole, hasAnyRole } = useAuth()

  const isClinical = hasAnyRole([
    'independent_surgeon',
    'trainee',
    'supervisor',
    'examiner',
    'department_manager',
    'institution_admin',
  ])
  const isMarketplace = hasRole('buyer') || hasRole('supplier')
  const isIndependent = hasRole('independent_surgeon')
  const isTrainee = hasRole('trainee')
  const isSupervisor = hasRole('supervisor')
  const isExaminer = hasRole('examiner')
  const isDeptManager = hasRole('department_manager')
  const isInstAdmin = hasRole('institution_admin')
  const isSupplier = hasRole('supplier')
  const isBuyer = hasRole('buyer')
  const isPlatformAdmin = hasRole('platform_admin')
  const canReview = isExaminer || isSupervisor
  const canManageTraining = isSupervisor || isDeptManager || isInstAdmin

  const mineQuery = useQuery({
    queryKey: ['dashboard-procedures-mine'],
    queryFn: () => apiFetch<Page<SurgicalProcedure>>('/procedures/?mine=1&page_size=5&ordering=-procedure_date'),
    enabled: isClinical,
  })
  const approvedQuery = useQuery({
    queryKey: ['dashboard-procedures-approved'],
    queryFn: () => apiFetch<Page<SurgicalProcedure>>('/procedures/?mine=1&status=approved&page_size=1'),
    enabled: isClinical,
  })
  const submittedQuery = useQuery({
    queryKey: ['dashboard-procedures-submitted'],
    queryFn: () => apiFetch<Page<SurgicalProcedure>>('/procedures/?status=submitted&page_size=1'),
    enabled: isClinical,
  })
  const returnedQuery = useQuery({
    queryKey: ['dashboard-procedures-returned'],
    queryFn: () => apiFetch<Page<SurgicalProcedure>>('/procedures/?mine=1&status=returned&page_size=1'),
    enabled: isClinical,
  })
  const placementQuery = useQuery({
    queryKey: ['dashboard-active-placement'],
    queryFn: () => apiFetch<Page<TrainingPlacement>>('/training/placements/?status=active&page_size=1'),
    enabled: isClinical,
  })
  const placementsCountQuery = useQuery({
    queryKey: ['dashboard-placements-count'],
    queryFn: () => apiFetch<Page<TrainingPlacement>>('/training/placements/?page_size=1'),
    enabled: canManageTraining || isTrainee || isExaminer,
  })
  const assessmentQueueQuery = useQuery({
    queryKey: ['dashboard-assessment-queue'],
    queryFn: () => apiFetch<Page<Assessment>>('/assessments/?status=submitted&page_size=1'),
    enabled: canReview || isExaminer,
  })
  const myAssessmentsQuery = useQuery({
    queryKey: ['dashboard-my-assessments'],
    queryFn: () => apiFetch<Page<Assessment>>('/assessments/?page_size=3'),
    enabled: isTrainee || isExaminer || isSupervisor,
  })
  const unreadQuery = useQuery({
    queryKey: ['dashboard-unread'],
    queryFn: () => apiFetch<{ count: number }>('/notifications/unread-count/'),
  })
  const recentNotificationsQuery = useQuery({
    queryKey: ['dashboard-notifications'],
    queryFn: () => apiFetch<Page<Notification>>('/notifications/?page_size=4'),
  })
  const ordersQuery = useQuery({
    queryKey: ['dashboard-orders'],
    queryFn: () => apiFetch<Page<Order>>('/marketplace/orders/?page_size=5'),
    enabled: isMarketplace,
  })
  const subscriptionQuery = useQuery({
    queryKey: ['dashboard-subscription'],
    queryFn: () => apiFetch<SubscriptionStatusPayload>('/marketplace/subscription/'),
    enabled: isSupplier,
    retry: false,
  })
  const supplierProductsQuery = useQuery({
    queryKey: ['dashboard-supplier-products'],
    queryFn: () => apiFetch<Page<Product>>('/marketplace/products/?mine=1&page_size=1'),
    enabled: isSupplier,
  })
  const auditQuery = useQuery({
    queryKey: ['dashboard-audit'],
    queryFn: () => apiFetch<Page<AuditEvent>>('/audit/?page_size=5'),
    enabled: isPlatformAdmin || isInstAdmin,
  })
  const institutionsQuery = useQuery({
    queryKey: ['dashboard-institutions'],
    queryFn: () => apiFetch<Page<Institution>>('/institutions/?page_size=1'),
    enabled: isPlatformAdmin,
  })

  if (!user) return null

  const activeRole = user.roles.find((assignment) => assignment.is_active)
  const firstName = user.first_name || user.full_name
  const mine = mineQuery.data?.results ?? []
  const activePlacement = placementQuery.data?.results?.[0]
  const recentOrders = ordersQuery.data?.results ?? []
  const unread = unreadQuery.data?.count ?? 0
  const notifications = recentNotificationsQuery.data?.results ?? []
  const flaggedMine = mine.filter((p) => p.is_flagged)
  const myAssessments = myAssessmentsQuery.data?.results ?? []

  const rolePanels: Array<{ title: string; subtitle: string; actions: Array<{ to: string; label: string; hint: string }> }> = []
  if (isIndependent) rolePanels.push({
    title: 'Independent surgeon workspace',
    subtitle: 'Track your own operative record, outcomes, and certification evidence.',
    actions: [
      { to: '/logbook/new', label: 'Create surgical record', hint: 'Draft a new case with structured fields and dictation transcript.' },
      { to: '/analytics', label: 'Review analytics', hint: 'Volume, flagged cases, practice adoption, and trends.' },
      { to: '/reports', label: 'Export reports', hint: 'Generate PDF/CSV reports for your own scope.' },
    ],
  })
  if (isTrainee) rolePanels.push({
    title: 'Trainee workspace',
    subtitle: 'Monitor progression, supervisor feedback, and required actions.',
    actions: [
      { to: '/logbook?mine=1', label: 'My logbook', hint: `Returned/needs attention: ${returnedQuery.data?.count ?? 0}.` },
      { to: '/training', label: 'My training placements', hint: activePlacement ? `Active: ${activePlacement.title}` : 'View assigned placements and progress.' },
      { to: '/training/assessments', label: 'Competency assessments', hint: 'Review outcomes and supervisor feedback.' },
    ],
  })
  if (isSupervisor) rolePanels.push({
    title: 'Supervising surgeon workspace',
    subtitle: 'Review assigned trainee work, flagged cases, and assessments.',
    actions: [
      { to: '/logbook?status=submitted', label: 'Review submitted cases', hint: `${submittedQuery.data?.count ?? 0} submitted in scope.` },
      { to: '/training/assessments?status=submitted', label: 'Assessment review queue', hint: `${assessmentQueueQuery.data?.count ?? 0} submitted assessments.` },
      { to: '/analytics', label: 'Trainee/supervisor analytics', hint: 'Compare trainee vs supervisor signals and flagged cases.' },
    ],
  })
  if (isExaminer) rolePanels.push({
    title: 'Examiner workspace',
    subtitle: 'Handle assigned assessments and competency outcomes (read-only clinical scope).',
    actions: [
      { to: '/training/assessments?status=submitted', label: 'Pending assessments', hint: `${assessmentQueueQuery.data?.count ?? 0} awaiting review.` },
      { to: '/training/assessments', label: 'Evaluation history', hint: 'Review completed assessments and outcomes.' },
      { to: '/analytics', label: 'Analytics (read-only)', hint: 'Inspect scoped outcomes; no case-flag management.' },
    ],
  })
  if (isDeptManager) rolePanels.push({
    title: 'Department manager workspace',
    subtitle: 'Oversee team throughput, approvals, flagged cases, and training compliance.',
    actions: [
      { to: '/analytics', label: 'Department analytics', hint: 'Case volume, flagged cases, adoption, and comparisons.' },
      { to: '/logbook?status=submitted', label: 'Cases awaiting review', hint: `${submittedQuery.data?.count ?? 0} submitted in scope.` },
      { to: '/training/placements', label: 'Training oversight', hint: `${placementsCountQuery.data?.count ?? 0} placements visible.` },
    ],
  })
  if (isInstAdmin) rolePanels.push({
    title: 'Institution administrator workspace',
    subtitle: 'Govern users, departments, compliance, and institution-wide analytics.',
    actions: [
      { to: '/institution', label: 'Manage institution', hint: 'Departments, memberships, invitations, and audit trail.' },
      { to: '/analytics', label: 'Institution analytics', hint: 'Institution-wide case and quality signals.' },
      { to: '/reports', label: 'Institution reports', hint: 'Generate operational/compliance exports.' },
    ],
  })
  if (isSupplier) rolePanels.push({
    title: 'Supplier workspace',
    subtitle: 'Manage catalog, orders, subscription, and commercial performance.',
    actions: [
      { to: '/supplier', label: 'Supplier dashboard', hint: 'Products, listings, and supplier operations.' },
      { to: '/marketplace/orders', label: 'Orders', hint: `${ordersQuery.data?.count ?? 0} visible orders.` },
      { to: '/marketplace/subscription', label: 'Subscription plan', hint: `Status: ${subscriptionQuery.data?.status ?? 'loading/unknown'}.` },
    ],
  })
  if (isBuyer) rolePanels.push({
    title: 'Buyer workspace',
    subtitle: 'Find products, track orders, and manage purchasing entitlements.',
    actions: [
      { to: '/marketplace', label: 'Browse catalog', hint: 'Search and purchase approved products.' },
      { to: '/marketplace/orders', label: 'My orders', hint: `${ordersQuery.data?.count ?? 0} orders.` },
      { to: '/marketplace/cart', label: 'Cart', hint: 'Review items before checkout.' },
    ],
  })
  if (isPlatformAdmin) rolePanels.push({
    title: 'Platform admin workspace',
    subtitle: 'Govern institutions, users, audit, reports, and commercial controls.',
    actions: [
      { to: '/admin', label: 'Platform administration', hint: 'Verification, moderation, disputes, audit/monitoring.' },
      { to: '/reports', label: 'Reports', hint: 'Platform and marketplace reporting.' },
      { to: '/institution', label: 'Institution oversight', hint: `${institutionsQuery.data?.count ?? 0} institutions visible.` },
    ],
  })

  return (
    <div className="page">
      <header className="page__header">
        <div>
          <h1 className="page__title">Welcome back, {firstName}</h1>
          <p className="page__subtitle">
            {activeRole ? roleLabel(activeRole.role) : 'Signed in'}
            {unread > 0 ? ` • ${unread} unread notification${unread === 1 ? '' : 's'}` : ''}
          </p>
        </div>
        <div className="badge-row">
          {isClinical && <Link to="/logbook/new" className="btn btn--primary btn--sm">New surgical record</Link>}
          {isClinical && <Link to="/logbook" className="btn btn--ghost btn--sm">Open logbook</Link>}
          {isClinical && <Link to="/analytics" className="btn btn--ghost btn--sm">Analytics</Link>}
          {isMarketplace && <Link to="/marketplace" className="btn btn--secondary btn--sm">Browse marketplace</Link>}
        </div>
      </header>

      {rolePanels.length > 0 && (
        <div className="account-grid">
          {rolePanels.map((panel) => (
            <Card key={panel.title} title={panel.title}>
              <p className="field__hint">{panel.subtitle}</p>
              <ul className="role-list">
                {panel.actions.map((action) => (
                  <li key={action.to + action.label}><RoleAction {...action} /></li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}

      <section className="stat-grid" aria-label={isClinical ? 'Logbook summary' : 'Workspace summary'}>
        {isClinical && (
          <>
            <StatCard label="My records" value={mineQuery.data?.count ?? (mineQuery.isPending ? '...' : 0)} hint="All statuses" to="/logbook?mine=1" />
            <StatCard label="Approved" value={approvedQuery.data?.count ?? (approvedQuery.isPending ? '...' : 0)} hint="Your approved records" to="/logbook?mine=1&status=approved" />
            <StatCard label="Awaiting review" value={submittedQuery.data?.count ?? (submittedQuery.isPending ? '...' : 0)} hint="Submitted records in scope" to="/logbook?status=submitted" />
            <StatCard label="Needs correction" value={returnedQuery.data?.count ?? (returnedQuery.isPending ? '...' : 0)} hint="Returned to you" to="/logbook?mine=1&status=returned" />
          </>
        )}
        {isSupplier && <StatCard label="My products" value={supplierProductsQuery.data?.count ?? (supplierProductsQuery.isPending ? '...' : 0)} hint="Supplier catalog items" to="/supplier" />}
        {isMarketplace && <StatCard label="Orders" value={ordersQuery.data?.count ?? (ordersQuery.isPending ? '...' : 0)} hint="Visible marketplace orders" to="/marketplace/orders" />}
        {isPlatformAdmin && <StatCard label="Institutions" value={institutionsQuery.data?.count ?? (institutionsQuery.isPending ? '...' : 0)} hint="Visible institutions" to="/institution" />}
        <StatCard label="Unread notifications" value={unreadQuery.isPending ? '...' : unread} hint="Review and workflow updates" to="/notifications" />
      </section>

      {isClinical && (
        <div className="account-grid">
          <Card title="Recent records" actions={<Link to="/logbook" className="btn btn--ghost btn--sm">View all</Link>}>
            {mineQuery.isPending ? (
              <div className="page-loading" role="status"><Spinner size="md" /><span>Loading records...</span></div>
            ) : mineQuery.isError ? (
              <ErrorState message={mineQuery.error instanceof Error ? mineQuery.error.message : 'Could not load your records.'} onRetry={() => void mineQuery.refetch()} />
            ) : mine.length === 0 ? (
              <EmptyState title="No records yet" message="Start your logbook with a draft surgical record." action={<Link to="/logbook/new" className="btn btn--primary btn--sm">New record</Link>} />
            ) : (
              <ul className="role-list">
                {mine.map((procedure) => {
                  const meta = statusMeta('procedure', procedure.status)
                  return (
                    <li key={procedure.id}>
                      <Link to={`/logbook/${procedure.id}`} className="record-inline">
                        <span>
                          <strong>{procedure.procedure_name}</strong>
                          <span className="field__hint">{procedure.reference} • {formatDate(procedure.procedure_date)}</span>
                        </span>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </Card>

          <div className="dashboard-aside">
            <Card title="Training & assessments">
              {placementQuery.isPending ? (
                <div className="page-loading" role="status"><Spinner size="md" /></div>
              ) : activePlacement ? (
                <div className="dashboard-focus">
                  <strong>{activePlacement.title}</strong>
                  <span className="field__hint">{activePlacement.trainee_detail.full_name} • {activePlacement.institution_name}</span>
                  <div className="badge-row">
                    <Badge tone="info">Active placement</Badge>
                    <Link to={`/training/placements/${activePlacement.id}`} className="btn btn--secondary btn--sm">Open progress</Link>
                  </div>
                </div>
              ) : (
                <p className="field__hint">No active placement is visible for your account.</p>
              )}
              {myAssessments.length > 0 && (
                <ul className="role-list">
                  {myAssessments.map((a) => (
                    <li key={a.id}>
                      <Link to={`/training/assessments/${a.id}`} className="record-inline">
                        <span>
                          <strong>{a.competency_detail?.title ?? 'Assessment'}</strong>
                          <span className="field__hint">{a.status} • {a.overall_level}</span>
                        </span>
                        <Badge tone={a.status === 'approved' ? 'success' : a.status === 'needs_correction' ? 'warning' : 'info'}>{a.status}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <div className="badge-row">
                <Link to="/training" className="btn btn--ghost btn--sm">Placements</Link>
                <Link to="/training/assessments" className="btn btn--ghost btn--sm">Assessments</Link>
                {canReview && <Link to="/training/assessments?status=submitted" className="btn btn--secondary btn--sm">Review queue{assessmentQueueQuery.data ? ` (${assessmentQueueQuery.data.count})` : ''}</Link>}
                {canManageTraining && <Link to="/training/placements/new" className="btn btn--ghost btn--sm">New placement</Link>}
              </div>
            </Card>

            <Card title="Notifications" actions={<Link to="/notifications" className="btn btn--ghost btn--sm">View all</Link>}>
              {recentNotificationsQuery.isPending ? (
                <div className="page-loading" role="status"><Spinner size="md" /></div>
              ) : notifications.length === 0 ? (
                <p className="field__hint">Nothing new. Updates about reviews and workflow actions appear here.</p>
              ) : (
                <ul className="role-list">
                  {notifications.map((notification) => (
                    <li key={notification.id}>
                      <strong>{notification.title}</strong>
                      <span className="field__hint">{notification.is_read ? '' : 'Unread • '}{formatDateTime(notification.created_at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}

      {isClinical && (flaggedMine.length > 0 || (canReview && (submittedQuery.data?.count ?? 0) > 0)) && (
        <Card title="Needs attention">
          <ul className="role-list">
            {flaggedMine.slice(0, 3).map((p) => (
              <li key={p.id}>
                <Link to={`/logbook/${p.id}`} className="record-inline">
                  <span><strong>{p.reference}</strong><span className="field__hint">{p.procedure_name} • flagged for review</span></span>
                  <Badge tone="warning">Flagged</Badge>
                </Link>
              </li>
            ))}
            {canReview && (submittedQuery.data?.count ?? 0) > 0 && (
              <li><Link to="/logbook?status=submitted" className="record-inline"><span><strong>Submitted cases awaiting review</strong><span className="field__hint">Review and return/approve in scope</span></span><Badge tone="info">{submittedQuery.data?.count ?? 0}</Badge></Link></li>
            )}
            {isTrainee && (returnedQuery.data?.count ?? 0) > 0 && (
              <li><Link to="/logbook?mine=1&status=returned" className="record-inline"><span><strong>Cases returned for correction</strong><span className="field__hint">Update and resubmit</span></span><Badge tone="warning">{returnedQuery.data?.count ?? 0}</Badge></Link></li>
            )}
          </ul>
        </Card>
      )}

      {isMarketplace && (
        <Card title="Marketplace activity" actions={<Link to="/marketplace/orders" className="btn btn--ghost btn--sm">All orders</Link>}>
          {ordersQuery.isPending ? (
            <div className="page-loading" role="status"><Spinner size="md" /></div>
          ) : ordersQuery.isError ? (
            <ErrorState message={ordersQuery.error instanceof Error ? ordersQuery.error.message : 'Could not load orders.'} onRetry={() => void ordersQuery.refetch()} />
          ) : recentOrders.length === 0 ? (
            <EmptyState title="No marketplace orders" message="Orders appear here after checkout, for buyers and suppliers alike." action={<Link to="/marketplace" className="btn btn--primary btn--sm">Browse catalog</Link>} />
          ) : (
            <ul className="role-list">
              {recentOrders.map((order) => {
                const meta = statusMeta('order', order.status)
                return (
                  <li key={order.id}>
                    <Link to={`/marketplace/orders/${order.id}`} className="record-inline">
                      <span>
                        <strong>{order.reference}</strong>
                        <span className="field__hint">{order.supplier_name} • {formatDateTime(order.placed_at)} • {formatMoney(order.total, order.currency)}</span>
                      </span>
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
          {isSupplier && subscriptionQuery.data && (
            <p className="field__hint">Seller subscription: <strong>{subscriptionQuery.data.status}</strong>{subscriptionQuery.data.current_period_end ? ` (ends ${formatDate(subscriptionQuery.data.current_period_end)})` : ''}. <Link to="/marketplace/subscription">Manage plan</Link></p>
          )}
        </Card>
      )}

      {(isPlatformAdmin || isInstAdmin) && (
        <Card title={isPlatformAdmin ? 'Recent platform audit' : 'Recent institution audit'} actions={<Link to={isPlatformAdmin ? '/admin' : '/institution'} className="btn btn--ghost btn--sm">Open workspace</Link>}>
          {auditQuery.isPending ? (
            <div className="page-loading" role="status"><Spinner size="md" /></div>
          ) : auditQuery.isError ? (
            <ErrorState message={auditQuery.error instanceof Error ? auditQuery.error.message : 'Could not load audit events.'} onRetry={() => void auditQuery.refetch()} />
          ) : (auditQuery.data?.results.length ?? 0) === 0 ? (
            <p className="field__hint">No recent audit events visible.</p>
          ) : (
            <ul className="role-list">
              {(auditQuery.data?.results ?? []).map((event) => (
                <li key={event.id}>
                  <strong>{event.action}</strong>
                  <span className="field__hint">{event.actor_email ?? 'system'} • {formatDateTime(event.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  )
}
