/**
 * THE OWNER AND ADMIN ALWAYS HOLD EVERY PERMISSION (the owner's decision, script 126 in the API).
 *
 * The server decides: GET /api/auth/me answers `fullAccess: true` for a user holding the Owner or Admin role, and
 * GET /api/roles marks those two roles `fullAccess`. The page only follows it - every permission check passes for
 * such a user, a code the list does not name yet included, and the Role permissions page shows the two roles ticked
 * and locked. The role names below are the API's FullAccessRoles and the database's security.fn_FullAccessRoles():
 * the same list, case and spaces ignored and nothing else. They are read here only where the page works from role
 * NAMES (who may cancel somebody else's request, who may tick the Owner role).
 *
 * No imports and nothing that reads the browser: `npm test` runs this with Node alone.
 */

const FULL_ACCESS_ROLES: readonly string[] = ['OWNER', 'ADMIN', 'ADMINISTRATOR', 'SYSTEMADMIN']

/**
 * A role name as the API and the database compare it: spaces removed, and only the plain letters A-Z count (any other
 * character - a full-width or accented letter, another kind of space - makes it another role), upper-cased. Null when
 * the name has such a character.
 */
function roleKey(name: string | null | undefined): string | null {
  if (name == null) return null
  const key = name.replace(/ /g, '')
  return /^[A-Za-z]+$/.test(key) ? key.toUpperCase() : null
}

/** Whether a role of this name always holds every permission (the Owner and the Admin, under their spellings). */
export function isFullAccessRole(name: string | null | undefined): boolean {
  const key = roleKey(name)
  return key != null && FULL_ACCESS_ROLES.includes(key)
}

/** Whether this is the Owner role (the one that approves payroll, and the only one that gives or takes itself). */
export function isOwnerRole(name: string | null | undefined): boolean {
  return roleKey(name) === 'OWNER'
}

/** What the Users page knows when it offers the Owner role. */
export interface OwnerRoleChange {
  /** The signed-in user's role names (from /me). */
  callerRoles: readonly string[] | null | undefined
  /** Whether the user being edited is the signed-in user; false for an account being created. */
  isSelf: boolean
  /** Whether anybody holds the Owner role today. */
  anyOwner: boolean
}

/**
 * May the signed-in user tick or untick the Owner role? The API's own rule (security.usp_User_AssertOwnerRoleChange,
 * the owner's "the last approval on the salaries must be by the owner"): the Owner may; nobody else gives it to himself;
 * anybody who manages users may name the first Owner while nobody holds the role. The server refuses the rest anyway.
 */
export function mayChangeOwnerRole({ callerRoles, isSelf, anyOwner }: OwnerRoleChange): boolean {
  if ((callerRoles ?? []).some(isOwnerRole)) return true
  return !isSelf && !anyOwner
}

/**
 * Why the Owner role cannot be ticked here, in the API's words: nobody gives it to himself ("self"), and while there is an
 * Owner only the Owner gives or takes it ("ownerOnly"). Null when it may be changed.
 */
export function ownerRoleHint(change: OwnerRoleChange): 'self' | 'ownerOnly' | null {
  if (mayChangeOwnerRole(change)) return null
  return change.isSelf && !change.anyOwner ? 'self' : 'ownerOnly'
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

/**
 * The roles picker's next value when the Owner role may not be changed (mayChangeOwnerRole said no): every other role
 * as picked, the Owner role exactly as it was - a removed chip comes back, a ticked one is dropped.
 */
export function keepOwnerRoleAsIs(
  next: readonly number[],
  previous: readonly number[],
  ownerRoleIds: ReadonlySet<number>,
): number[] {
  return [...next.filter((id) => !ownerRoleIds.has(id)), ...previous.filter((id) => ownerRoleIds.has(id))]
}
