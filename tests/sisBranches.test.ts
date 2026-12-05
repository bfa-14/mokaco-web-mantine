/**
 * SETTINGS > SIS LINK > BRANCHES (API script 133): each HRMS branch beside the SIS branch it is matched with. A branch
 * not matched starts on SIS's proposal (saved only by Save); SIS's head office reads "Head office" and is said once;
 * inactive SIS branches and saved matches SIS no longer lists stay choices, marked; the WHOLE map is sent with SIS's
 * code, name and head-office flag; the form knows when it differs from what is saved; branches with staff and no SIS
 * branch are named; "Bring the branches from SIS" lists what it would create. Run with `npm test`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  sisBranchChoices,
  sisBranchLabel,
  sisBranchesChanged,
  sisBranchesPayload,
  sisIsProposal,
  sisMatchedNames,
  sisMissingLabels,
  sisNoBranchPick,
  sisPickOf,
  sisStartPick,
  sisUnmatchedWithStaff,
  type SisBranchWords,
} from '../src/pages/settings/sisBranchRules.ts'
import type { SisBranchesView } from '../src/types/sis.ts'

const words: SisBranchWords = {
  headOffice: 'Head office',
  inactive: (l) => `${l} (inactive in SIS)`,
  notFound: (l) => `${l} (not listed by SIS now)`,
}

/** As E2E_PAYROLL.md read it from the local SIS: HO (head office), HAMRA, MAIN, VERDUN (inactive). */
function view(over: Partial<SisBranchesView> = {}): SisBranchesView {
  return {
    hrmsBranches: [
      { branchId: 2, name: 'Hamra', isActive: true, match: null,
        proposed: { sisBranchId: 4, sisBranchCode: 'HAMRA', sisBranchName: 'Hamra', isHeadOffice: false, by: 'name' }, employeeCount: 2 },
      { branchId: 1, name: 'Main Branch - Beirut', isActive: true,
        match: { sisBranchId: 3, sisBranchCode: 'HO', sisBranchName: 'Head office', isHeadOffice: true, foundInSis: true, sisIsActive: true },
        proposed: null, employeeCount: 1 },
      { branchId: 7, name: 'Kiosk', isActive: true, match: null, proposed: null, employeeCount: 3 },
      { branchId: 8, name: 'Old shop', isActive: false,
        match: { sisBranchId: 9, sisBranchCode: 'OLD', sisBranchName: 'Old shop', isHeadOffice: false, foundInSis: false, sisIsActive: null },
        proposed: null, employeeCount: 0 },
    ],
    sisBranches: [
      { id: 4, code: 'HAMRA', name: 'Hamra', isActive: true, isHeadOffice: false, matchedBranchIds: [] },
      { id: 1, code: 'MAIN', name: 'Main branch', isActive: true, isHeadOffice: false, matchedBranchIds: [] },
      { id: 3, code: 'HO', name: 'Head office', isActive: true, isHeadOffice: true, matchedBranchIds: [1] },
      { id: 5, code: 'VERDUN', name: 'Verdun', isActive: false, isHeadOffice: false, matchedBranchIds: [] },
    ],
    sisSource: 'branches',
    sisProblem: null,
    sisNote: null,
    company: 'Moka&Co',
    noBranch: null,
    employeesWithoutBranch: 1,
    missingInHrms: [{ id: 1, code: 'MAIN', name: 'Main branch' }],
    ...over,
  }
}

test('a SIS branch reads "Name (CODE)"; the head office says so once', () => {
  assert.equal(sisBranchLabel({ id: 4, name: 'Hamra', code: 'HAMRA', isHeadOffice: false }, words), 'Hamra (HAMRA)')
  assert.equal(sisBranchLabel({ id: 4, name: 'Hamra', code: 'Hamra', isHeadOffice: false }, words), 'Hamra')
  assert.equal(sisBranchLabel({ id: 3, name: 'Head office', code: 'HO', isHeadOffice: true }, words), 'Head office (HO)')
  assert.equal(sisBranchLabel({ id: 6, name: 'Achrafieh HQ', code: 'ACH', isHeadOffice: true }, words), 'Head office · Achrafieh HQ (ACH)')
  assert.equal(sisBranchLabel({ id: 6, name: null, code: null, isHeadOffice: false }, words), '#6')
})

test('the choices: the head office first, inactive ones marked, and a saved match SIS no longer lists', () => {
  assert.deepEqual(sisBranchChoices(view(), words), [
    { value: '3', label: 'Head office (HO)' },
    { value: '4', label: 'Hamra (HAMRA)' },
    { value: '1', label: 'Main branch (MAIN)' },
    { value: '5', label: 'Verdun (VERDUN) (inactive in SIS)' },
    { value: '9', label: 'Old shop (OLD) (not listed by SIS now)' },
  ])
  // SIS not read: only what is saved
  assert.deepEqual(sisBranchChoices(view({ sisBranches: [], sisSource: null }), words).map((c) => c.value), ['3', '9'])
})

test('a branch starts on its match, else on SIS proposal; what the person picks wins (an emptied pick is not matched)', () => {
  const v = view()
  assert.equal(sisStartPick(v.hrmsBranches[0]), '4')           // proposed by name
  assert.equal(sisStartPick(v.hrmsBranches[1]), '3')           // matched to the head office
  assert.equal(sisStartPick(v.hrmsBranches[2]), null)
  assert.equal(sisPickOf(v.hrmsBranches[0], { 2: '1' }), '1')
  assert.equal(sisPickOf(v.hrmsBranches[0], { 2: null }), null)
  assert.equal(sisIsProposal(v.hrmsBranches[0], {}), true)
  assert.equal(sisIsProposal(v.hrmsBranches[0], { 2: '1' }), false)
  assert.equal(sisIsProposal(v.hrmsBranches[1], {}), false)
  assert.equal(sisNoBranchPick(v, undefined), null)
  assert.equal(sisNoBranchPick(view({ noBranch: v.hrmsBranches[1].match }), undefined), '3')
  assert.equal(sisNoBranchPick(view({ noBranch: v.hrmsBranches[1].match }), null), null)
})

test('the form differs from what is saved while a proposal waits, or a pick or "no branch" changed', () => {
  const v = view()
  assert.equal(sisBranchesChanged(v, {}, undefined), true)                 // Hamra's proposal is not saved yet
  const saved = view({ hrmsBranches: v.hrmsBranches.map((b) => (b.branchId === 2 ? { ...b, match: { ...b.proposed!, foundInSis: true, sisIsActive: true }, proposed: null } : b)) })
  assert.equal(sisBranchesChanged(saved, {}, undefined), false)
  assert.equal(sisBranchesChanged(saved, { 7: '1' }, undefined), true)
  assert.equal(sisBranchesChanged(saved, { 7: null }, undefined), false)    // emptied what was empty
  assert.equal(sisBranchesChanged(saved, {}, '3'), true)
})

test('the WHOLE map is sent, with SIS code, name and head-office flag; "no branch" too', () => {
  const v = view()
  assert.deepEqual(sisBranchesPayload(v, { 7: '1' }, '3'), {
    items: [
      { branchId: 2, sisBranchId: 4, sisBranchCode: 'HAMRA', sisBranchName: 'Hamra', isHeadOffice: false },
      { branchId: 1, sisBranchId: 3, sisBranchCode: 'HO', sisBranchName: 'Head office', isHeadOffice: true },
      { branchId: 7, sisBranchId: 1, sisBranchCode: 'MAIN', sisBranchName: 'Main branch', isHeadOffice: false },
      // SIS no longer lists it: sent as saved
      { branchId: 8, sisBranchId: 9, sisBranchCode: 'OLD', sisBranchName: 'Old shop', isHeadOffice: false },
    ],
    noBranch: { sisBranchId: 3, sisBranchCode: 'HO', sisBranchName: 'Head office', isHeadOffice: true },
  })
  const cleared = sisBranchesPayload(v, { 2: null }, null)
  assert.deepEqual(cleared.items[0], { branchId: 2, sisBranchId: null, sisBranchCode: null, sisBranchName: null, isHeadOffice: false })
  assert.equal(cleared.noBranch, null)
})

test('branches with staff and no SIS branch are named; the SIS side lists who goes where; Bring lists what it creates', () => {
  const v = view()
  assert.deepEqual(sisUnmatchedWithStaff(v, {}).map((b) => b.name), ['Kiosk'])
  assert.deepEqual(sisUnmatchedWithStaff(v, { 7: '4' }).map((b) => b.name), [])
  assert.deepEqual(sisUnmatchedWithStaff(v, { 2: null, 7: '4' }).map((b) => b.name), ['Hamra'])
  const names = sisMatchedNames(v, { 7: '4' })
  assert.deepEqual(names.get(4), ['Hamra', 'Kiosk'])
  assert.deepEqual(names.get(3), ['Main Branch - Beirut'])
  assert.equal(names.get(1), undefined)
  assert.deepEqual(sisMissingLabels(v), ['Main branch (MAIN)'])
  assert.deepEqual(sisMissingLabels(view({ missingInHrms: [{ id: 6, code: null, name: 'Jbeil' }] })), ['Jbeil'])
})
