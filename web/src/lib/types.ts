export type RoleAssignment = {
  id: string
  role: string
  institution: string | null
  institution_name: string | null
  department: string | null
  department_name: string | null
  is_active: boolean
}

export type User = {
  id: string
  email: string
  first_name: string
  last_name: string
  full_name: string
  is_verified: boolean
  is_platform_admin: boolean
  mfa_enabled: boolean
  roles: RoleAssignment[]
  /** A newer Terms of Service is published and this user has not accepted it. */
  requires_terms_acceptance?: boolean
  created_at: string
  updated_at: string
}

export type UserSummary = Pick<
  User,
  'id' | 'email' | 'first_name' | 'last_name' | 'full_name' | 'is_verified' | 'is_platform_admin' | 'roles' | 'created_at'
>

export type LoginResponse = {
  mfa_required: boolean
  access?: string
  refresh?: string
  user?: User
  mfa_token?: string
  expires_in?: number
}

export type RegisterResponse = {
  message: string
  user: User
  verification_token?: string
}

export type MessageResponse = { message: string }

// ── Pagination ──
export type Page<T> = {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

// ── Organizations ──
export type Institution = {
  id: string
  name: string
  slug?: string
  institution_type: string
  city: string
  country: string
  address?: string
  website?: string
  contact_email?: string
  is_active: boolean
}

export type Department = {
  id: string
  institution: string
  institution_name?: string
  name: string
  code?: string
  is_active: boolean
}

export type Specialty = {
  id: string
  name: string
  code?: string
  description?: string
  is_active: boolean
}

export type Membership = {
  id: string
  user: string
  user_detail: UserSummary
  role: string
  institution: string | null
  institution_name: string | null
  department: string | null
  department_name: string | null
  is_active: boolean
  granted_by: string | null
  created_at: string
  updated_at: string
}

export type Invitation = {
  id: string
  institution: string
  institution_name: string
  email: string
  role: string
  department: string | null
  invited_by: string | null
  invited_by_email: string | null
  token: string
  expires_at: string
  accepted_at: string | null
  revoked_at: string | null
  created_at: string
}

export type AuditEvent = {
  id: string
  action: string
  actor: string | null
  actor_email: string | null
  object_type: string
  object_pk: string
  institution: string | null
  institution_name: string | null
  ip_address: string | null
  user_agent: string
  request_id: string
  metadata: Record<string, unknown>
  created_at: string
}

export type PatientReference = {
  id: string
  institution: string
  code: string
  label: string
  is_active: boolean
}

// ── Logbook ──
export type ProcedureStatusValue =
  | 'draft'
  | 'submitted'
  | 'under_review'
  | 'approved'
  | 'returned'
  | 'archived'

export type ParticipantRoleValue =
  | 'primary_operator'
  | 'assistant'
  | 'observer'
  | 'anaesthetist'
  | 'anaesthesia_nurse'

export type AnaesthesiaTypeValue =
  | ''
  | 'general'
  | 'spinal'
  | 'epidural'
  | 'regional_block'
  | 'local'
  | 'sedation'
  | 'combined'
  | 'other'

export type ProcedureParticipant = {
  id: string
  /** null for staff outside STAR (external_name/external_title are set instead). */
  user: string | null
  user_detail: UserSummary | null
  external_name: string
  external_title: string
  role: ParticipantRoleValue
  created_at: string
}

/** One team row as written through the nested `participants` field. */
export type ParticipantWrite =
  | { user: string; role: ParticipantRoleValue }
  | { external_name: string; external_title: string; role: ParticipantRoleValue }

export type PostOpReportSection = {
  key: string
  label_fr: string
  label_en: string
  value: string
}

export type PostOpReport = {
  procedure_id: string
  reference: string
  status: ProcedureStatusValue
  version: number
  sections: PostOpReportSection[]
}

export type SurgicalProcedure = {
  id: string
  reference: string
  status: ProcedureStatusValue
  institution: string
  institution_name: string
  department: string | null
  department_name: string | null
  specialty: string | null
  specialty_name: string | null
  patient_reference: string | null
  patient_reference_code: string | null
  procedure_date: string
  category: string
  procedure_name: string
  operating_room: string
  preoperative_diagnosis: string
  procedure_performed: string
  indication_preop: string
  indication_postop: string
  operative_findings: string
  steps_performed: string
  anaesthesia_type: AnaesthesiaTypeValue
  anaesthesia_type_other: string
  summary: string
  complications: string
  postoperative: string
  training_objectives: string
  dictation_transcript?: string
  is_flagged: boolean
  author: string
  author_detail: UserSummary
  participants: ProcedureParticipant[]
  version: number
  submitted_at: string | null
  approved_at: string | null
  archived_at: string | null
  created_at: string
  updated_at: string
}

export type ProcedureAttachment = {
  id: string
  original_name: string
  declared_content_type: string
  detected_kind: string
  size_bytes: number
  uploaded_by: string
  uploaded_by_detail: UserSummary
  download_url: string
  created_at: string
}

export type ProcedureReview = {
  id: string
  decision: string
  reason: string
  from_status: string
  to_status: string
  review_version: number | null
  reviewer: string | null
  reviewer_detail: UserSummary | null
  created_at: string
}

export type ProcedureVersion = {
  id: string
  version: number
  change_kind: string
  snapshot: Record<string, unknown>
  changed_by: string | null
  changed_by_detail: UserSummary | null
  change_summary: string
  created_at: string
}

export type TranscriptionResult = {
  text: string
  language: string
  provider: string
  simulated: boolean
  confidence: number
  uncertain: boolean
}

export type ProcedureCreatePayload = {
  institution: string
  department?: string | null
  specialty?: string | null
  patient_reference?: string | null
  procedure_date: string
  category: string
  procedure_name: string
  operating_room?: string
  preoperative_diagnosis?: string
  procedure_performed?: string
  indication_preop?: string
  indication_postop?: string
  summary?: string
  complications?: string
  postoperative?: string
  training_objectives?: string
}

// ── Reports ──
export type ReportStatusValue = 'pending' | 'running' | 'succeeded' | 'failed'

export type ReportJob = {
  id: string
  institution: string | null
  institution_name: string | null
  report_type: string
  format: 'csv' | 'pdf'
  parameters: Record<string, string>
  status: ReportStatusValue
  error: string | null
  row_count: number | null
  artifact_name: string | null
  completed_at: string | null
  expires_at: string | null
  download_url: string | null
  created_at: string
}

// ── Marketplace ──
export type ProductCategory = {
  id: string
  name: string
  slug: string
  is_active: boolean
}

export type Product = {
  id: string
  supplier: string
  supplier_name: string
  category: string | null
  category_name: string | null
  name: string
  description: string
  sku: string
  image?: string | null
  image_url?: string | null
  image_credit?: string | null
  unit_price: string
  currency: string
  available_quantity: number
  reserved_quantity: number
  free_quantity: number
  is_published: boolean
  approval_status: string
  specifications?: Record<string, unknown>
  regulatory_notes?: string
  is_active: boolean
  created_at?: string
}

export type CartItem = {
  id: string
  product: string
  product_detail: Product
  quantity: number
  line_total: string
}

export type OrderItem = {
  id: string
  product: string | null
  product_name: string
  product_sku: string
  product_description: string
  quantity: number
  unit_price: string
  line_total: string
}

export type OrderStatusValue =
  | 'pending_payment'
  | 'paid'
  | 'cancelled'
  | 'shipped'
  | 'delivered'
  | 'refunded'

export type PaymentStatusValue =
  | 'pending'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'refunded'

export type PaymentEvent = {
  id: string
  event_type: string
  signature_valid: boolean
  created_at: string
}

export type Payment = {
  id: string
  order: string
  provider: string
  status: PaymentStatusValue
  amount: string
  currency: string
  idempotency_key: string
  provider_reference: string | null
  failure_reason: string
  paid_at: string | null
  events: PaymentEvent[]
  created_at: string
}

export type Refund = {
  id: string
  order: string
  status: 'pending' | 'approved' | 'rejected'
  amount: string
  currency: string
  reason: string
  decision_reason: string
  created_at: string
}

export type Shipment = {
  id: string
  status: 'shipped' | 'delivered'
  tracking_number: string
  shipped_at: string | null
  delivered_at: string | null
}

export type DisputeEvidence = {
  id: string
  body: string
  file_name: string | null
  created_at: string
}

export type Dispute = {
  id: string
  order: string
  status: 'open' | 'resolved'
  description: string
  resolution: string | null
  resolution_note: string
  evidence_entries: DisputeEvidence[]
  created_at: string
}

export type Order = {
  id: string
  reference: string
  buyer: string
  buyer_detail?: UserSummary
  supplier: string
  supplier_name: string
  status: OrderStatusValue
  currency: string
  subtotal: string
  total: string
  shipping_name: string
  shipping_address: string
  shipping_phone: string
  placed_at: string
  paid_at: string | null
  cancelled_at: string | null
  cancel_reason: string
  items: OrderItem[]
  payments: Payment[]
  refunds: Refund[]
  shipment: Shipment | null
  dispute: Dispute | null
}

export type SupplierProfileValue = {
  id: string
  user: string
  user_detail?: UserSummary
  company_name: string
  contact_email: string
  contact_phone?: string
  address?: string
  commercial_notes?: string
  verification_status: string
  verified_at?: string | null
  suspension_reason?: string
  created_at?: string
}

// ── Seller subscription (M8) ──
export type SubscriptionPlanValue = 'monthly' | 'semiannual' | 'annual'

export type SubscriptionPlanOption = {
  plan: SubscriptionPlanValue
  price_fcfa: number
  duration_months: number
}

export type SubscriptionStatusValue =
  | 'none'
  | 'pending'
  | 'active'
  | 'renewed'
  | 'expired'
  | 'cancelled'
  | 'failed'

export type SubscriptionStatusPayload = {
  status: SubscriptionStatusValue
  plan: SubscriptionPlanValue | null
  amount_fcfa: number
  currency: string
  starts_at: string | null
  expires_at: string | null
  server_now: string
  can_publish: boolean
  remaining_seconds: number
  renewal_available: boolean
  visibility_policy: string
  plans: SubscriptionPlanOption[]
}

export type SubscriptionPayment = {
  id: string
  subscription: string | null
  subscription_detail?: {
    id: string
    reference: string
    plan: SubscriptionPlanValue
    status: SubscriptionStatusValue
    amount: string
    currency: string
    starts_at: string | null
    expires_at: string | null
    created_at: string
  }
  provider: string
  status: 'pending' | 'succeeded' | 'failed' | 'cancelled' | 'refunded'
  amount: string
  currency: string
  provider_reference: string | null
  failure_reason: string
  paid_at: string | null
  created_at: string
}

// ── Training ──
export type PlacementStatusValue = 'active' | 'completed' | 'cancelled'

export type TrainingPlacement = {
  id: string
  title: string
  institution: string
  institution_name: string
  department: string | null
  department_name: string | null
  trainee: string
  trainee_detail: UserSummary
  supervisor: string | null
  supervisor_detail: UserSummary | null
  start_date: string
  end_date: string | null
  status: PlacementStatusValue
  objectives: string
  closure_reason: string
  expected_competencies: Competency[]
  expected_competency_ids?: string[]
  created_by: string | null
  completed_at: string | null
  cancelled_at: string | null
  created_at: string
  updated_at: string
}

export type Competency = {
  id: string
  institution: string
  institution_name: string
  code: string
  title: string
  description: string
  specialty: string | null
  specialty_name: string | null
  order: number
  is_active: boolean
  current_rubric: CompetencyRubricVersion | null
  created_at: string
  updated_at: string
}

export type RubricLevel = { key: string; label: string; rank?: number }
export type RubricCriterion = { key: string; label: string }
export type RubricContent = { scale?: RubricLevel[]; criteria?: RubricCriterion[] }

export type CompetencyRubricVersion = {
  id: string
  competency: string
  version: number
  levels: RubricContent
  notes: string
  is_current: boolean
  created_by: string | null
  created_at: string
}

export type AssessmentStatusValue =
  | 'draft'
  | 'submitted'
  | 'approved'
  | 'needs_correction'
  | 'rejected'

export type Assessment = {
  id: string
  placement: string
  trainee_detail: UserSummary
  competency: string
  competency_code: string
  rubric_version: string
  rubric_version_number: number
  procedure: string | null
  assessor: string
  assessor_detail: UserSummary
  status: AssessmentStatusValue
  scores: Record<string, string>
  overall_level: string
  feedback: string
  decision_reason: string
  decided_by: string | null
  decided_by_detail: UserSummary | null
  submitted_at: string | null
  decided_at: string | null
  created_at: string
  updated_at: string
}

export type ExaminerAssignment = {
  id: string
  placement: string
  examiner: string
  examiner_detail: UserSummary
  assigned_by: string | null
  created_at: string
}

// ── Notifications ──
export type NotificationCategoryValue =
  | 'record_submitted'
  | 'review_assigned'
  | 'record_approved'
  | 'record_rejected'
  | 'correction_requested'
  | 'placement_milestone'
  | 'competency_updated'
  | 'order_confirmed'
  | 'payment_changed'
  | 'shipment_updated'
  | 'refund_updated'
  | 'dispute_updated'

export type Notification = {
  id: string
  category: NotificationCategoryValue
  title: string
  body: string
  link: string | null
  actor: string | null
  actor_detail: UserSummary | null
  object_type: string | null
  object_pk: string | null
  institution: string | null
  is_read: boolean
  read_at: string | null
  created_at: string
}

export type NotificationPreference = {
  category: NotificationCategoryValue
  in_app: boolean
  email: boolean
}

// ── Placement progress ──
export type PlacementProgress = {
  placement_id: string
  procedures_performed: number
  procedures_assisted: number
  procedures_observed: number
  records_awaiting_review: number
  approved_records: number
  rejected_records: number
  competency_progress: { competency_code: string; level: string | null }[]
  placement_completion: number
}

// ── Policies & Legal Center (Milestone 9) ──
export type PolicyLanguage = 'en' | 'fr'

export type PolicyPublishedVersion = {
  id: string
  language: PolicyLanguage
  version: string
  status: string
  published_at: string | null
  effective_date: string | null
}

export type PolicyListItem = {
  id: string
  slug: string
  title: string
  category: string
  summary: string
  published_versions: PolicyPublishedVersion[]
}

export type PolicyDetail = {
  id: string
  policy_slug: string
  policy_summary: string
  language: PolicyLanguage
  version: string
  status: string
  title: string
  body: string
  effective_date: string | null
  published_at: string | null
  last_reviewed_at: string | null
  translation_of: { id: string; language: PolicyLanguage; version: string } | null
  related?: { slug: string; title: string }[]
}

export type PolicyVersionHistoryItem = {
  id: string
  language: PolicyLanguage
  version: string
  status: string
  published_at: string | null
  effective_date: string | null
  last_reviewed_at: string | null
}

export type ConsentContextValue =
  | 'registration'
  | 'account'
  | 'marketplace'
  | 'subscription'
  | 'clinical'
  | 'mobile'

export type ConsentRecord = {
  id: string
  policy_slug: string
  policy_title: string
  version: string
  context: ConsentContextValue
  withdrawn_at: string | null
  withdrawn_reason: string
  created_at: string
}

export type ConsentStatusItem = {
  policy: string
  title: string
  current_version: string
  consent_current: boolean
  latest_withdrawn_at: string | null
}

export type PrivacyRequestItem = {
  id: string
  kind: 'access' | 'export' | 'deletion' | 'correction' | 'other'
  kind_label: string
  status: 'open' | 'in_review' | 'completed' | 'rejected'
  response_note: string
  handled_at: string | null
  created_at: string
}

export type AdminPrivacyRequestItem = PrivacyRequestItem & {
  user_email: string
  message: string
}

export type AdminPolicyVersion = {
  id: string
  policy_slug: string
  language: PolicyLanguage
  version: string
  status: string
  title: string
  body: string
  effective_date: string | null
  published_at: string | null
  approved_by_email: string | null
  review_note: string
}


export type AnalyticsDistribution = { label: string; count: number; percent: number }
export type AnalyticsVolumePoint = { date: string; total: number; normal: number; flagged: number }
export type AnalyticsProcedureRow = {
  procedure: string
  category?: string
  cases: number
  percent: number
  flagged: number
  flagged_percent: number
}
export type AnalyticsPracticeRow = {
  practice: string
  adoption_percent: number
  department_average_percent: number
  historical_trend: number
  explore_url: string
}
export type AnalyticsSurgeonRow = {
  surgeon_id: string
  surgeon_name: string
  role: string
  total_cases: number
  flagged_cases: number
  flagged_percent: number
  approved_cases: number
  completion_percent: number
  average_cases_per_month: number
  assessments_total?: number
  assessments_approved?: number
  latest_overall_level?: string | null
  latest_feedback?: string | null
  competency_progress?: Array<{ competency: string; title: string; status: string; overall_level: string | null }>
}
export type AnalyticsFlaggedCase = {
  id: string
  reference: string
  date: string
  procedure: string
  surgeon: string
  reason: string
  status: string
  resolution: string
}
export type AnalyticsRecentCase = {
  id: string
  reference: string
  date: string
  procedure: string
  surgeon: string
  is_flagged: boolean
  flag_reason?: string
  resolution?: string
}
export type SurgeonAnalytics = {
  filters: {
    date_from: string
    date_to: string
    institution: string | null
    department: string | null
    surgeon: string | null
    procedure_name: string | null
    view: string
  }
  scope: {
    level: 'individual' | 'department' | 'institution'
    label: string
    institution_id: string | null
    institution_name: string | null
    department_id: string | null
    department_name: string | null
    surgeon_id: string | null
    surgeon_name: string | null
  }
  access: { can_view_flagged_resolution: boolean; can_export: boolean; can_flag_cases: boolean }
  summary: {
    total_cases: number
    recorded_cases: number
    unrecorded_cases: number
    unrecorded_note?: string
    flagged_cases: number
    flagged_percent: number
    approved_cases: number
    completion_percent: number
    comparative_note: string
  }
  case_volume: {
    total: number
    including_unrecorded: number
    flagged: number
    flagged_percent: number
    distribution: AnalyticsDistribution[]
  }
  volume_by_date: AnalyticsVolumePoint[]
  procedure_distribution: AnalyticsProcedureRow[]
  practice_adoption: AnalyticsPracticeRow[]
  case_mix?: AnalyticsDistribution[]
  complexity_profile?: Array<{ label: string; count: number; percent: number }>
  experience_profile?: { unique_procedures: number; active_days: number; latest_case_date: string | null; average_cases_per_active_day: number }
  comparison?: { scope_label: string; comparison_label: string; metrics: Array<{ label: string; scope_value: number; comparison_value: number }> }
  by_surgeon: AnalyticsSurgeonRow[]
  by_procedure_type: Array<{
    procedure: string
    category: string
    total_cases: number
    flagged_cases: number
    flagged_percent: number
  }>
  trainee_vs_supervisor?: Array<{
    group: string
    members: number
    total_cases: number
    flagged_percent: number
    completion_percent: number
    avg_cases_per_member: number
  }>
  supervisor_evaluations?: Array<{
    id: string
    date: string
    trainee: string | null
    assessor: string | null
    competency: string
    status: string
    overall_level: string
    feedback: string
    decision_reason: string
  }>
  competency_progression?: Array<{
    surgeon_id: string
    surgeon_name: string
    latest_overall_level: string | null
    items: Array<{ competency: string; title: string; status: string; overall_level: string | null }>
  }>
  flagged_cases: AnalyticsFlaggedCase[]
  recent_cases: AnalyticsRecentCase[]
  historical_comparison: Array<{ period: string; current: number; previous: number; change_percent: number }>
  selectors: {
    surgeons: Array<{ id: string; name: string; role: string }>
    departments: Array<{ id: string; name: string }>
    procedure_types: Array<{ value: string; label: string }>
    institutions: Array<{ id: string; name: string }>
  }
}

