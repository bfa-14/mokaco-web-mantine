/**
 * SETTINGS > SIS LINK > BRANCHES (API script 133): every HRMS branch beside the SIS branch it is matched with.
 *
 *   - A branch already matched shows its match; one not matched yet shows SIS's proposal (same name or code, case and
 *     spaces ignored), already chosen in the form but saved only by "Save".
 *   - Any SIS branch can be chosen, SIS's head office included (shown as "Head office"); several HRMS branches may go
 *     to one SIS branch. A branch left empty is not matched: its payroll is not sent ("Match the branch ... first").
 *   - "Employees with no branch go to" is chosen the same way (empty = not chosen: such staff with a cost stop a send).
 *   - The whole map is sent on Save, each with SIS's code, name and head-office flag as SIS showed them.
 *   - A saved match SIS no longer lists (deleted, or not visible to the SIS user) stays a choice, marked as such.
 *
 * No imports but types, and nothing that reads the browser: `npm test` runs this with Node alone.
 */
import type { SisBranchListItem, SisBranchMatch, SisBranchesSavePayload, SisBranchesView, SisHrmsBranch } from '../../types/sis'

/** The words a choice is labelled with (the page passes its own). */
export interface SisBranchWords {
  headOffice: string
  /** "{{name}} (inactive in SIS)" */
  inactive: (label: string) => string
  /** "{{name}} (not found in SIS now)" */
  notFound: (label: string) => string
}

/** A SIS branch as a choice shows it: "Name (CODE)", the head office as "Head office · Name (CODE)". */
export function sisBranchLabel(b: { name: string | null; code: string | null; isHeadOffice: boolean; id: number }, words: Pick<SisBranchWords, 'headOffice'>): string {
  const name = b.name?.trim() || b.code?.trim() || `#${b.id}`
  const base = b.code && b.code.trim() && b.code.trim() !== name ? `${name} (${b.code.trim()})` : name
  // SIS's head office is often called "Head office" already: said once
  if (!b.isHeadOffice || name.toLowerCase() === words.headOffice.toLowerCase()) return base
  return `${words.headOffice} · ${base}`
}

/** The choices: SIS's branches as read now (inactive ones marked), plus any saved match SIS did not list now. */
export function sisBranchChoices(view: SisBranchesView, words: SisBranchWords): { value: string; label: string }[] {
  const out = new Map<string, string>()
  const sorted = [...view.sisBranches].sort((a, b) => Number(b.isHeadOffice) - Number(a.isHeadOffice) || (a.name ?? '').localeCompare(b.name ?? ''))
  for (const b of sorted) {
    const label = sisBranchLabel(b, words)
    out.set(String(b.id), b.isActive ? label : words.inactive(label))
  }
  const saved = [...view.hrmsBranches.map((h) => h.match), view.noBranch].filter((m): m is SisBranchMatch => m != null)
  for (const m of saved) {
    const value = String(m.sisBranchId)
    if (out.has(value)) continue
    out.set(value, words.notFound(sisBranchLabel({ id: m.sisBranchId, name: m.sisBranchName, code: m.sisBranchCode, isHeadOffice: m.isHeadOffice }, words)))
  }
  return [...out.entries()].map(([value, label]) => ({ value, label }))
}

/** What the form starts with for a branch: its saved match, else SIS's proposal, else nothing. */
export function sisStartPick(branch: SisHrmsBranch): string | null {
  if (branch.match) return String(branch.match.sisBranchId)
  if (branch.proposed) return String(branch.proposed.sisBranchId)
  return null
}

/** The form's choices: what the person changed, over what it started with. */
export type SisPicks = Record<number, string | null>

export function sisPickOf(branch: SisHrmsBranch, picks: SisPicks): string | null {
  return branch.branchId in picks ? picks[branch.branchId] || null : sisStartPick(branch)
}

/** The "no branch" choice: what the person chose (undefined = untouched), over what is saved. */
export function sisNoBranchPick(view: SisBranchesView, pick: string | null | undefined): string | null {
  if (pick !== undefined) return pick || null
  return view.noBranch ? String(view.noBranch.sisBranchId) : null
}

/** A proposal shown in the form and not saved yet. */
export function sisIsProposal(branch: SisHrmsBranch, picks: SisPicks): boolean {
  return !branch.match && !!branch.proposed && sisPickOf(branch, picks) === String(branch.proposed.sisBranchId)
}

/** Does the form differ from what is saved (a proposal still to save counts)? */
export function sisBranchesChanged(view: SisBranchesView, picks: SisPicks, noBranchPick: string | null | undefined): boolean {
  const branchChanged = view.hrmsBranches.some((b) => {
    const saved = b.match ? String(b.match.sisBranchId) : null
    return sisPickOf(b, picks) !== saved
  })
  const savedNoBranch = view.noBranch ? String(view.noBranch.sisBranchId) : null
  return branchChanged || sisNoBranchPick(view, noBranchPick) !== savedNoBranch
}

/** SIS's facts of a chosen branch: as SIS lists it now, else as saved or proposed. Null when unknown. */
function factsOf(id: number, view: SisBranchesView, branch?: SisHrmsBranch): { code: string | null; name: string | null; isHeadOffice: boolean } | null {
  const fromSis: SisBranchListItem | undefined = view.sisBranches.find((b) => b.id === id)
  if (fromSis) return { code: fromSis.code, name: fromSis.name, isHeadOffice: fromSis.isHeadOffice }
  const known = [branch?.match, view.noBranch, ...view.hrmsBranches.map((h) => h.match)].find((m) => m?.sisBranchId === id)
  if (known) return { code: known.sisBranchCode, name: known.sisBranchName, isHeadOffice: known.isHeadOffice }
  if (branch?.proposed?.sisBranchId === id) return { code: branch.proposed.sisBranchCode, name: branch.proposed.sisBranchName, isHeadOffice: branch.proposed.isHeadOffice }
  return null
}

/** The body of PUT /api/sis/branches: EVERY HRMS branch (null = not matched) and the "no branch" choice. */
export function sisBranchesPayload(view: SisBranchesView, picks: SisPicks, noBranchPick: string | null | undefined): SisBranchesSavePayload {
  const items = view.hrmsBranches.map((b) => {
    const pick = sisPickOf(b, picks)
    if (pick == null) return { branchId: b.branchId, sisBranchId: null, sisBranchCode: null, sisBranchName: null, isHeadOffice: false }
    const id = Number(pick)
    const facts = factsOf(id, view, b)
    return { branchId: b.branchId, sisBranchId: id, sisBranchCode: facts?.code ?? null, sisBranchName: facts?.name ?? null, isHeadOffice: facts?.isHeadOffice ?? false }
  })
  const none = sisNoBranchPick(view, noBranchPick)
  let noBranch: SisBranchesSavePayload['noBranch'] = null
  if (none != null) {
    const id = Number(none)
    const facts = factsOf(id, view)
    noBranch = { sisBranchId: id, sisBranchCode: facts?.code ?? null, sisBranchName: facts?.name ?? null, isHeadOffice: facts?.isHeadOffice ?? false }
  }
  return { items, noBranch }
}

/** Active HRMS branches with staff and no SIS branch in the form: their payroll would not be sent. */
export function sisUnmatchedWithStaff(view: SisBranchesView, picks: SisPicks): SisHrmsBranch[] {
  return view.hrmsBranches.filter((b) => b.isActive && b.employeeCount > 0 && sisPickOf(b, picks) == null)
}

/** For each SIS branch, the HRMS branches the form sends to it now (saved or not): the SIS side of the page. */
export function sisMatchedNames(view: SisBranchesView, picks: SisPicks): Map<number, string[]> {
  const out = new Map<number, string[]>()
  for (const b of view.hrmsBranches) {
    const pick = sisPickOf(b, picks)
    if (pick == null) continue
    const id = Number(pick)
    out.set(id, [...(out.get(id) ?? []), b.name])
  }
  return out
}

/** "Main branch (MAIN)" for each SIS branch "Bring the branches from SIS" would create. */
export function sisMissingLabels(view: SisBranchesView): string[] {
  return view.missingInHrms.map((b) => {
    const name = b.name?.trim() || b.code?.trim() || `#${b.id}`
    return b.code && b.code.trim() && b.code.trim() !== name ? `${name} (${b.code.trim()})` : name
  })
}
