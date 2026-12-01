/**
 * Role sets that gate whole workspaces.
 *
 * Kept in one place so navigation (which hides the section) and the screen
 * guard (which re-checks a typed URL) can never drift apart.
 */

/**
 * Roles that may read clinical data (logbook and training).
 *
 * Platform admins are deliberately absent: they moderate the platform and
 * never open an operative record (spec §6.5).
 */
export const CLINICAL_ROLES = [
  'independent_surgeon',
  'trainee',
  'supervisor',
  'examiner',
  'department_manager',
  'institution_admin',
]

/**
 * Roles that can request at least one report: clinical roles see the logbook
 * and training reports, buyers and suppliers see their marketplace reports,
 * and platform admins keep the marketplace summary, which only they can ask
 * for.
 */
export const REPORT_ROLES = [
  ...CLINICAL_ROLES,
  'buyer',
  'supplier',
  'platform_admin',
]
