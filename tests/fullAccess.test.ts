/**
 * THE OWNER AND ADMIN ALWAYS HOLD EVERY PERMISSION (script 126 in the API). The page follows the server's
 * `fullAccess` flag for every permission check, and reads the two roles' names only where it works from names.
 * Run with `npm test`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isFullAccessRole, isOwnerRole, keepOwnerRoleAsIs, mayChangeOwnerRole, permissionCheck } from '../src/auth/fullAccess.ts'

test('the Owner and the Admin under their spellings, and nobody else', () => {
  for (const name of ['Owner', 'Admin', 'owner', 'ADMIN', 'Administrator', 'System Admin', 'SystemAdmin', ' Owner ']) {
    assert.equal(isFullAccessRole(name), true, name)
  }
  for (const name of ['HR', 'General Manager', 'OperationsManager', 'Manager', 'Employee', 'Owners', '', null, undefined]) {
    assert.equal(isFullAccessRole(name), false, String(name))
  }
})

test('a name that only looks like Owner or Admin is another role, as in the API and the database', () => {
  // full-width ADMIN, a dotless i, an ideographic space, a no-break space, an accented letter
  for (const name of ['\uFF21\uFF24\uFF2D\uFF29\uFF2E', 'adm\u0131n\u0131strator', 'System\u3000Admin', 'Owner\u00A0', '\u00D3wner']) {
    assert.equal(isFullAccessRole(name), false, name)
    assert.equal(isOwnerRole(name), false, name)
  }
  assert.equal(isFullAccessRole('system admin'), true)
})

test('only the Owner gives or takes the Owner role; the first Owner is named by somebody else', () => {
  assert.equal(isOwnerRole('Owner'), true)
  assert.equal(isOwnerRole(' owner '), true)
  assert.equal(isOwnerRole('Admin'), false)
  assert.equal(mayChangeOwnerRole({ callerRoles: ['Owner'], isSelf: false, anyOwner: true }), true)
  assert.equal(mayChangeOwnerRole({ callerRoles: ['Owner'], isSelf: true, anyOwner: true }), true)
  assert.equal(mayChangeOwnerRole({ callerRoles: ['Admin'], isSelf: false, anyOwner: true }), false)
  assert.equal(mayChangeOwnerRole({ callerRoles: ['Admin'], isSelf: true, anyOwner: false }), false)
  assert.equal(mayChangeOwnerRole({ callerRoles: ['Admin'], isSelf: false, anyOwner: false }), true)
  assert.equal(mayChangeOwnerRole({ callerRoles: null, isSelf: false, anyOwner: true }), false)
})

test('a picker that may not change the Owner role keeps it as it was', () => {
  const owner = new Set([2])
  assert.deepEqual(keepOwnerRoleAsIs([3, 2], [3], owner), [3])         // ticking the Owner role does nothing
  assert.deepEqual(keepOwnerRoleAsIs([3], [2, 3], owner), [3, 2])      // removing it puts it back
  assert.deepEqual(keepOwnerRoleAsIs([4, 3], [2, 3], owner), [4, 3, 2]) // the other roles change as picked
})

test('a full-access user passes every code, one the list never named included', () => {
  const can = permissionCheck({ fullAccess: true, permissions: [] })
  assert.equal(can('USER_MANAGE'), true)
  assert.equal(can('A_CODE_ADDED_NEXT_YEAR'), true)
})

test('anybody else holds exactly the codes /me listed, and an unknown user holds nothing', () => {
  const can = permissionCheck({ fullAccess: false, permissions: ['EMP_VIEW'] })
  assert.equal(can('EMP_VIEW'), true)
  assert.equal(can('EMP_EDIT'), false)
  assert.equal(permissionCheck(null)('EMP_VIEW'), false)
  assert.equal(permissionCheck({})('EMP_VIEW'), false)
  // only the boolean the server sends counts, never a string that looks like it
  assert.equal(permissionCheck({ fullAccess: 'true', permissions: [] })('EMP_VIEW'), false)
})

test('the same four names as the API and the database', () => {
  const here = dirname(fileURLToPath(import.meta.url))
  const api = resolve(here, '../../MokaCo.HRMS/MokaCo.HRMS.Model/Security/FullAccessRoles.cs')
  let source: string
  try {
    source = readFileSync(api, 'utf8')
  } catch {
    return // the API repository is not checked out beside this one: nothing to compare
  }
  const names = /"Owner", "Admin", "Administrator", "SystemAdmin"/.test(source)
  assert.equal(names, true, 'FullAccessRoles.cs no longer names Owner, Admin, Administrator, SystemAdmin: change src/auth/fullAccess.ts with it')
})
