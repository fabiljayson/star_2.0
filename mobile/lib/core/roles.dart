/// Roles that may read clinical data (logbook and training).
///
/// Mirrors `web/src/auth/roles.ts`, minus platform admins: they moderate the
/// platform and never open an operative record (spec §6.5).
const clinicalRoles = <String>{
  'independent_surgeon',
  'trainee',
  'supervisor',
  'examiner',
  'department_manager',
  'institution_admin',
};
