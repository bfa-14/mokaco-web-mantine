/**
 * THE OWNER AND ADMIN ALWAYS HOLD EVERY PERMISSION (the owner's decision, script 126 in the API).
 *
 * The server decides: GET /api/auth/me answers `fullAccess: true` for a user holding the Owner or Admin role, and
 * GET /api/roles marks those two roles `fullAccess`. The page only follows it - every permission check passes for
 * such a user, a code the list does not name yet included, and the Role permissions page shows the two roles ticked
 * and locked. The role names below are the API's FullAccessRoles and the database's security.fn_FullAccessRoles():
 * the same list, case and spaces ignored. They are read here only where the page works from role NAMES (who may
 * cancel somebody else's request).
 *
 * No imports and nothing that reads the browser: `npm test` runs this with Node alone.
 */

const FULL_ACCESS_ROLES: readonly string[] = ['OWNER', 'ADMIN', 'ADMINISTRATOR', 'SYSTEMADMIN']

/** Whether a role of this name always holds every permission (the Owner and the Admin, under their spellings). */
export function isFullAccessRole(name: string | null | undefined): boolean {
  if (name == null) return false
  return FULL_ACCESS_ROLES.includes(name.replace(/ /g, '').toUpperCase())
}

/** What the page needs from the signed-in user to answer a permission question. */
export interface PermissionSource {
  fullAccess?: unknown
  permissions?: readonly string[] | null
}

/**
 * The permission check every page uses (AuthProvider's hasPermission): true for every code when the server says the
 * user has full access, otherwise the codes /me listed. Unknown permissions fail CLOSED - see AuthContextValue.
 */
export function permissionCheck(user: PermissionSource | null | undefined): (code: string) => boolean {
  if (user?.fullAccess === true) return () => true
  const codes = new Set(user?.permissions ?? [])
  return (code: string) => codes.has(code)
}
