/**
 * THE SIS SENTENCES OF THE SERVER, READ IN THE READER'S LANGUAGE (scripts 127 and 133).
 *
 * The HRMS writes its own sentences about a send to SIS in English: the answer of "Check with SIS", each row of the send
 * log (Settings > SIS link > Last sends), each attempt of a run's history, the summary's lines. Those it writes from
 * fixed words (with counts, numbers and names inside) are recognised here and given back through the page's own keys;
 * SIS's own words inside them (a refusal, a date rule) stay as SIS wrote them, isolated so they keep their order inside
 * an Arabic sentence. Anything not recognised is null: the caller shows the server's text as it is (dir="auto").
 *
 * The sentences that still name the old buttons ("Retry", "Post to SIS") are worded with the button's name today:
 * "Send again".
 *
 * The sentences about bookings sent to SIS (script 133, part E) are worded by bookings/bookingSisWords.ts, asked after
 * the payroll ones.
 *
 * The Arabic sentences put SIS's long English words on a line of their own ("\n"; the pages show these texts with
 * white-space: pre-line), so an English refusal does not wrap back and forth inside an Arabic line.
 *
 * Pure: the words come in through `t`, so `npm test` checks every pattern with Node alone.
 */
import { iso, sisProblemsText, type Translate } from './payrollServerWords.ts'
import { bookingSisSentence } from '../bookings/bookingSisWords.ts'

/** The tail the server adds when SIS may have saved the expenses although its answer never came. */
const MAY_HAVE_SAVED = ' SIS may have saved the expenses anyway: Retry looks in SIS first, so nothing is posted twice.'

/** The tail the server adds to a refusal with a date in it. */
const DATE_ADVICE =
  ' The day must be open in SIS, and an earlier day needs the SIS user\'s back-dating permission; or choose "the day it is sent" on the SIS link page.'

/** Whole sentences, word for word. */
const FIXED: Record<string, string> = {
  "SIS's answer to the check does not read as a check (it did not say \"dryRun\": true, or it said it saved the rows). Nothing more was sent. SIS may have saved the expenses anyway: look in SIS; Retry looks in SIS first, so nothing is posted twice.":
    'sis.server.notACheck',
  'SIS says it SAVED the rows of a check (dry run): look in SIS before sending anything again.': 'sis.server.checkSaved',
  "SIS's answer to a check does not say it was a check (no \"dryRun\": true).": 'sis.server.checkNotSaid',
  'SIS did not save the rows and gave no reason.': 'sis.server.noReason',
  'SIS did not save the expenses and gave no reason.': 'sis.server.noReason',
  'The posting was stopped before SIS answered. SIS may have saved the expenses anyway: Retry looks in SIS first, so nothing is posted twice.':
    'sis.server.stoppedOutside',
  'The HRMS could not record this send in its log, so nothing was sent to SIS. Try again in a moment.': 'sis.server.logFailed',
  'The SIS sends need docs/133_sis_sends_branches_bookings.sql on this database. Ask the administrator to apply it.': 'sis.server.missingScript',
  'The SIS user needs Branches.View to see every SIS branch: only the branches it may post to are shown.': 'sis.branches.lookupsNote',
  'No HRMS branch is matched with SIS yet. Match them on the Branches part of this page: an unmatched branch is not sent.': 'sis.server.noneMatched',
  'A cancelled run is not checked with SIS.': 'sis.server.checkCancelled',
  'Not sent: the total is 0 or less, and SIS takes only amounts above 0.': 'sis.server.rowZero',
  'Not sent: no SIS branch, and the total is 0 or less.': 'sis.server.rowNoBranchZero',
  'This run has no payslips to check.': 'sis.server.checkNoPayslips',
  // Settings > SIS link > Branches: the answers of Save and "Bring the branches from SIS"
  'Nothing to bring: every active SIS branch already has an HRMS branch.': 'sis.branches.server.nothingToBring',
}

/** Settings > SIS link > Branches, Save's answer: how many branches are matched, then where staff with no branch go. */
const BRANCHES_SAVED =
  /^Saved: (?:no HRMS branch is|(\d+) HRMS branch(?:es)? (?:is|are)) matched with SIS\. Employees with no branch(?:: (not chosen)| go to (.+))\.$/s

/** "Bring the branches from SIS": the branches created, then each one whose name is too long for the HRMS. */
const BRANCHES_CREATED = /^Created (\d+) HRMS branch(?:es)? from SIS and matched (?:it|them): (.+?)\.((?: SIS's branch ".+?" has a name longer than \d+ characters: add it in HRMS by hand\.)*)$/s
const BRANCH_TOO_LONG = /SIS's branch "(.+?)" has a name longer than (\d+) characters: add it in HRMS by hand\./g

/** The branches whose names are too long for the HRMS, each in the reader's words. */
function tooLong(text: string, t: Translate): string[] {
  return [...text.matchAll(BRANCH_TOO_LONG)].map((m) => t('sis.branches.server.tooLong', { name: iso(m[1]), max: iso(m[2]) }))
}

/** One sentence (no tails) in the reader's words, or null. */
function sentence(text: string, t: Translate): string | null {
  const fixed = FIXED[text]
  if (fixed) return t(fixed)
  let m: RegExpExecArray | null

  // "Check with SIS" (script 133)
  m = /^SIS checked (\d+) rows? and would take (?:them all|it) \(nothing was saved\)\.$/.exec(text)
  if (m) return t('sis.server.checkOk', { count: Number(m[1]) })
  m = /^SIS would refuse (\d+) of (\d+) rows?\. Nothing was saved\. See each row\.$/.exec(text)
  if (m) return t('sis.server.checkRefused', { refused: iso(m[1]), count: Number(m[2]) })
  m = /^SIS already holds this run's expenses \((.+)\)\. A send would mark the run posted and send nothing again\.$/.exec(text)
  if (m) return t('sis.server.checkAlreadyInSis', { numbers: iso(m[1]) })
  m = /^SIS already has expenses with this run's reference \((.+?): (.+?)\) that do not match this run \((.+?)(?: USD)?\)\. A send would stop and send nothing: check them in SIS\.$/.exec(text)
  if (m) return t('sis.server.checkMismatch', { numbers: iso(m[1]), held: iso(m[2]), total: iso(m[3]) })
  m = /^SIS's answer to the check left out row\(s\) (.+), so nothing was sent for real\. Nothing was saved in SIS; Retry when SIS answers every row\.$/.exec(text)
  if (m) return t('sis.server.checkRowsMissing', { rows: iso(m[1]) })

  // the send log (script 133): the HRMS's own words for SIS's answer
  m = /^SIS checked (\d+) rows? and found nothing wrong \(a check: nothing was saved\)\.$/.exec(text)
  if (m) return t('sis.server.sendChecked', { count: Number(m[1]) })
  m = /^SIS saved (\d+) rows? \(it gave no numbers\)\.$/.exec(text)
  if (m) return t('sis.server.sendSavedNoNumbers', { count: Number(m[1]) })
  m = /^SIS saved (\d+) rows?: (.+)\.$/.exec(text)
  if (m) return t('sis.server.sendSaved', { count: Number(m[1]), numbers: iso(m[2]) })
  m = /^SIS refused: (.+) Nothing was saved\.$/s.exec(text)
  if (m) return t('sis.server.sendRefused', { sisText: iso(m[1]) })
  m = /^SIS's answer left out row\(s\) (.+)\. Nothing was saved\.$/.exec(text)
  if (m) return t('sis.server.sendRowsMissing', { rows: iso(m[1]) })
  m = /^The automatic send to SIS stopped on an unexpected error \((.+?)\) before anything was sent\. Use "Send again" on the run page\.$/.exec(text)
  if (m) return t('sis.server.workerError', { type: iso(m[1]) })
  m = /^The automatic send to SIS did not start: (.+)$/s.exec(text)
  if (m) return t('sis.server.workerNotStarted', { reason: sisServerText(m[1], t) ?? iso(m[1]) })

  // an attempt of a run's history (script 127)
  m = /^Posted to SIS: (.+) \((.+) USD, dated (\d{4}-\d{2}-\d{2})\)\.$/.exec(text)
  if (m) return t('sis.run.msg.posted', { numbers: iso(m[1]), total: iso(m[2]), date: iso(m[3]) })
  m = /^Posted to SIS: (.+) \((.+) USD\)\.$/.exec(text)
  if (m) return t('sis.run.msg.postedNoDate', { numbers: iso(m[1]), total: iso(m[2]) })
  m = /^Already in SIS: (.+) \(found by the run's reference; nothing new was sent\)\.$/.exec(text)
  if (m) return t('sis.run.msg.alreadyInSis', { numbers: iso(m[1]) })
  m = /^SIS refused the expenses: (.+)$/s.exec(text)
  if (m) return t('sis.server.refusedExpenses', { sisText: iso(m[1]) })

  // Settings > SIS link > Branches (script 133)
  m = BRANCHES_SAVED.exec(text)
  if (m) {
    const count = m[1] ? t('sis.branches.server.saved', { count: Number(m[1]) }) : t('sis.branches.server.savedNone')
    const where = m[2]
      ? t('sis.branches.server.noBranchNotChosen')
      : t('sis.branches.server.noBranchTo', { name: m[3] === 'Head office' ? t('sis.branches.headOffice') : iso(m[3]) })
    return `${count} ${where}`
  }
  m = BRANCHES_CREATED.exec(text)
  if (m) return [t('sis.branches.server.created', { count: Number(m[1]), names: iso(m[2]) }), ...tooLong(m[3], t)].join(' ')
  if (/^(?:SIS's branch ".+?" has a name longer than \d+ characters: add it in HRMS by hand\.(?: |$))+$/s.test(text)) return tooLong(text, t).join(' ')

  // SIS could not be asked (the client's sentences)
  m = /^SIS could not be reached at (\S+?)(?: on this computer \((127\.0\.0\.1:\d+)\))?: (.+?)( Check that nginx answers for \S+ on 127\.0\.0\.1\.)?$/s.exec(text)
  if (m) {
    const said = m[2]
      ? t('sis.server.unreachableHere', { host: iso(m[1]), local: iso(m[2]), reason: iso(m[3]) })
      : t('sis.server.unreachable', { host: iso(m[1]), reason: iso(m[3]) })
    return m[4] ? [said, t('sis.server.unreachableNginx', { host: iso(m[1]) })].join(said.includes('\n') ? '\n' : ' ') : said
  }
  m = /^SIS \((.+?)\) did not answer in time\. Try again later\.$/.exec(text)
  if (m) return t('sis.server.timeout', { host: iso(m[1]) })
  m = /^SIS is not working right now \(error (\d+)\)\. Try again later\.$/.exec(text)
  if (m) return t('sis.server.serverError', { status: iso(m[1]) })
  m = /^SIS \((.+?)\) answered without saying whether it saved the rows \(its answer has no "saved"\)\.$/.exec(text)
  if (m) return t('sis.server.noSaved', { host: iso(m[1]) })
  m = /^The SIS user may not do this \((.+?)\): (.+?) Give it (Branches\.View|the Expenses permissions) in SIS\.$/s.exec(text)
  if (m)
    return t(m[3] === 'Branches.View' ? 'sis.server.forbiddenBranches' : 'sis.server.forbiddenExpenses', { sisText: iso(m[2]) })

  // the bookings sent to SIS (script 133, part E): states, refusals, checks, the Whish number, the Bookings card
  const booking = bookingSisSentence(text, t, (inner) => sisServerText(inner, t) ?? iso(inner))
  if (booking != null) return booking

  // the planner's problems (one or several)
  return sisProblemsText(text, t)
}

/**
 * A SIS sentence of the server in the reader's words, or null (show the server's text then). The two tails the server
 * adds - "SIS may have saved the expenses anyway: Retry looks in SIS first..." and the advice about closed or earlier
 * days - are worded by the page and kept whatever comes before them, which stays as the server wrote it when it is not
 * a sentence this page knows.
 */
export function sisServerText(text: string | null | undefined, t: Translate): string | null {
  if (!text) return null
  let body = text.trim()
  const tails: string[] = []
  if (body.endsWith(MAY_HAVE_SAVED.trim()) && body !== MAY_HAVE_SAVED.trim()) {
    body = body.slice(0, body.length - MAY_HAVE_SAVED.trim().length).trim()
    tails.push(t('sis.server.mayHaveSaved'))
  }
  if (body.endsWith(DATE_ADVICE.trim())) {
    body = body.slice(0, body.length - DATE_ADVICE.trim().length).trim()
    tails.unshift(t('sis.server.dateAdvice'))
  }
  const said = sentence(body, t)
  if (said == null && tails.length === 0) return null
  // a sentence that puts SIS's own words on a line of their own (the Arabic ones) keeps its tails on lines of their own
  return [said ?? body, ...tails].join(said?.includes('\n') ? '\n' : ' ')
}

/** The server's sentence in the reader's words when this page knows it; as the server wrote it otherwise. */
export function sisSay(text: string | null | undefined, t: Translate): string {
  return sisServerText(text, t) ?? text ?? ''
}
