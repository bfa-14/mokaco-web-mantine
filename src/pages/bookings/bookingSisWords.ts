/**
 * THE BOOKINGS-TO-SIS SENTENCES OF THE SERVER, READ IN THE READER'S LANGUAGE (API script 133, part E).
 *
 * The HRMS writes its own sentences about a booking sent to SIS in English: the state of a booking and of each of its
 * payments (the drawer's SIS block), the refusals of "Send again" and "Check with SIS", the answer of a check, the send
 * log's rows, the Whish number refusals of the payment form and the refund dialog, and the answer of Settings > SIS link
 * > Bookings. Those it writes from fixed words (with a reference, an invoice number, a day or an amount inside) are
 * recognised here and given back through the page's own keys (sis.booking.server.*); SIS's own words inside them stay as
 * SIS wrote them, isolated so they keep their order inside an Arabic sentence. Anything not recognised is null: the
 * caller shows the server's text as it is (dir="auto").
 *
 * The server's days read "2 Dec 2026": the English keeps them so ({{day}}), the Arabic shows the ISO day ({{dayIso}}),
 * as the rest of the Arabic pages do. Its clock times are UTC and say so.
 *
 * sisServerWords.sentence() asks this module after its own (payroll) sentences, so every page that words a SIS sentence
 * (the drawer, Settings > SIS link's "Not posted to SIS" and "Last sends") words these too. `inner` words a sentence
 * found inside another one (SIS's lost answer, a link problem) the same way, or gives it back as it is.
 *
 * Pure: the words come in through `t`, so `npm test` checks every pattern with Node alone.
 */
import { iso, type Translate } from '../payroll/payrollServerWords.ts'

const K = 'sis.booking.server.'

/** Whole sentences, word for word. */
const FIXED: Record<string, string> = {
  'Not sent: "Send bookings to SIS" is off (Settings > SIS link).': 'off',
  'Not sent: a booking goes to SIS once it is confirmed.': 'notConfirmed',
  'Not sent: it was marked a no-show without being confirmed, so there is nothing to invoice.': 'noShowNotConfirmed',
  'This booking was marked a no-show without being confirmed: nothing is sent to SIS.': 'sendNoShowNotConfirmed',
  'Cancelled before it reached SIS (SIS does not have it): nothing more is sent.': 'cancelledBeforeSis',
  'Not sent yet: the HRMS sends it within a minute.': 'notPickedUp',
  'Waiting: the SIS link is off.': 'linkOff',
  'Waiting to be sent to SIS.': 'waiting',
  'Being sent to SIS right now.': 'sending',
  'Cancelled before it was sent to SIS: nothing was sent.': 'cancelledBefore',
  "Nothing to invoice: the booking's total is 0.": 'zeroTotal',
  'Choose the branch of bookings on the SIS link page.': 'noBranch',
  'Answer lost: check the payment in SIS before sending it again.': 'lostPayment',
  'Refunds are not sent to SIS: SIS has no way to receive them yet. Record them in SIS by hand.': 'refundsNote',
  'A no-show keeps its invoice in SIS: nothing more is sent for it.': 'noShowNote',
  'SIS has no "Whish" payment method of its own: the SIS administrator adds one (type Other) before Whish payments are sent.':
    'whishMethodNote',
  'Refunds are not sent to SIS.': 'refundNotSent',
  'Goes to SIS with the invoice.': 'goesWithInvoice',
  'Sent to SIS once the invoice is there.': 'afterInvoice',
  'Waiting to be cancelled in SIS.': 'cancelWaiting',
  'Being cancelled in SIS right now.': 'cancelSending',
  'SIS refused the cancel.': 'cancelRefused',
  'SIS refused it.': 'refusedNoWords',
  'Posted in SIS (it gave no invoice number).': 'postedNoNumber',
  'Already in SIS (it gave no invoice number).': 'alreadyNoNumber',
  'Sent with the invoice.': 'withInvoiceNoNumber',
  'Posted in SIS.': 'postedPlain',
  'Cancelled in SIS.': 'cancelledPlain',
  "The booking's total is 0: there is nothing to invoice.": 'zeroTotalProblem',
  'This booking has no MC- reference, so SIS could not know it again. Ask the administrator.': 'noRef',
  'The booking has no guest name, which SIS needs.': 'noGuest',
  '"Send bookings to SIS" is off. Turn it on in Settings > SIS link first.': 'sendOff',
  'The SIS link is off. Turn it on in Settings > SIS link first.': 'sendLinkOff',
  'This booking is not confirmed: a booking goes to SIS once it is confirmed.': 'sendNotConfirmed',
  'This booking was cancelled before it was sent to SIS: nothing is sent.': 'sendCancelledBefore',
  'This booking is being sent to SIS right now. Wait a moment and look again.': 'sendBusy',
  'Sending a booking to SIS needs the SIS link permission or the booking management permission.': 'sendForbidden',
  'Checking a booking with SIS needs the SIS link permission or the booking management permission.': 'checkForbidden',
  'This booking does not exist.': 'notFound',
  'Enter the Whish transaction number.': 'whishRequired',
  'The Whish transaction number can be at most 50 characters.': 'whishTooLong',
  'The Whish transaction number can hold only letters, digits and - _ / .': 'whishChars',
  'A Whish transaction number goes only with a Whish payment.': 'whishOnlyWhish',
  'This Whish transaction number is already recorded on another payment.': 'whishTakenOther',
  'Saved. Bookings are not sent to SIS.': 'savedOff',
  'A SIS payment method name can be at most 100 characters.': 'sisNameTooLong',
  'SIS does not have bookings yet (it answered "not found" to the bookings import).': 'notYet',
  'SIS does not have bookings yet.': 'notYet',
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** The server's "2 Dec 2026" as yyyy-MM-dd; the text as it came when it is not one. */
export function serverDayIso(text: string): string {
  const m = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})$/.exec(text.trim())
  const month = m ? MONTHS.indexOf(m[2]) : -1
  if (!m || month < 0) return text
  return `${m[3]}-${String(month + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`
}

/** A server day for a sentence: as written (English) and as an ISO day (Arabic), each isolated. */
const day = (text: string) => ({ day: iso(text), dayIso: iso(serverDayIso(text)) })

/** "booking MC-1A2B3C4D" / "the payment of booking ..." / "the cancel of booking ..." (what SIS does not know). */
function what(text: string, t: Translate): string {
  let m = /^booking (\S+)$/.exec(text)
  if (m) return t(`${K}what.booking`, { ref: iso(m[1]) })
  m = /^the payment of booking (\S+)$/.exec(text)
  if (m) return t(`${K}what.payment`, { ref: iso(m[1]) })
  m = /^the cancel of booking (\S+)$/.exec(text)
  if (m) return t(`${K}what.cancel`, { ref: iso(m[1]) })
  return iso(text)
}

/** The sentence that opens Send again's answer when the invoice is in SIS ("Posted in SIS: INV-1." ...). */
const FIRST = /^((?:Posted|Already) in SIS(?:: \S+| \(it gave no invoice number\))\.) (.+)$/s

/**
 * A bookings-to-SIS sentence of the server in the reader's words, or null. `inner` words a sentence found inside this one
 * (or gives it back as it came).
 */
export function bookingSisSentence(text: string, t: Translate, inner: (text: string) => string): string | null {
  const fixed = FIXED[text]
  if (fixed) return t(K + fixed)
  let m: RegExpExecArray | null

  // the states (the drawer's SIS block, the summary, the send log)
  m = /^Not sent: made before bookings were sent to SIS \(from (.+?)\)\.$/.exec(text)
  if (m) return t(`${K}notIncluded`, day(m[1]))
  m = /^Posted in SIS: (\S+)\.$/.exec(text)
  if (m) return t(`${K}posted`, { number: iso(m[1]) })
  m = /^Already in SIS: (\S+)\.$/.exec(text)
  if (m) return t(`${K}already`, { number: iso(m[1]) })
  m = /^Sent with the invoice (\S+)\.$/.exec(text)
  if (m) return t(`${K}withInvoice`, { number: iso(m[1]) })
  m = /^Cancelled in SIS: (\S+)\.$/.exec(text)
  if (m) return t(`${K}cancelled`, { number: iso(m[1]) })
  m = /^Cancelled in SIS(?:: (\S+))?\. \(SIS says: (.+)\)$/s.exec(text)
  if (m) return m[1] ? t(`${K}cancelledSisSays`, { number: iso(m[1]), sisText: iso(m[2]) }) : t(`${K}cancelledSisSaysNoNumber`, { sisText: iso(m[2]) })
  m = /^SIS's answer was lost\. The HRMS asks again after (\d{1,2}:\d{2}) \(UTC\); SIS never takes a booking twice\.(?: \((.+)\))?$/s.exec(text)
  if (m) return m[2] ? t(`${K}lostImportWhy`, { time: iso(m[1]), why: inner(m[2]) }) : t(`${K}lostImport`, { time: iso(m[1]) })
  m = /^SIS's answer to the cancel was lost\. The HRMS asks again after (\d{1,2}:\d{2}) \(UTC\)\.(?: \((.+)\))?$/s.exec(text)
  if (m) return m[2] ? t(`${K}lostCancelWhy`, { time: iso(m[1]), why: inner(m[2]) }) : t(`${K}lostCancel`, { time: iso(m[1]) })
  m = /^Waiting: (.+) The HRMS tries again every hour\.$/s.exec(text)
  if (m) return t(`${K}notAvailable`, { why: inner(m[1]) })
  m = /^This part of SIS is switched off for the company \(SIS says: "(.+)"\)\. It must be switched on in SIS first\.$/s.exec(text)
  if (m) return t(`${K}moduleOff`, { sisText: iso(m[1]) })
  m = /^Waiting: (.+)$/s.exec(text)
  if (m) return t(`${K}waitingFor`, { why: inner(m[1]) })
  m = /^SIS already had booking (\S+) before this send: check in SIS whether this payment is recorded before sending it again\.$/.exec(text)
  if (m) return t(`${K}skipUnknownPayment`, { ref: iso(m[1]) })
  m = /^The SIS payment method for (.+) is not set\.$/.exec(text)
  if (m) return t(`${K}methodNotSet`, { method: iso(m[1]) })

  // Send again's answer: the invoice's sentence, then a payment's or the cancel's
  m = FIRST.exec(text)
  if (m) {
    const first = inner(m[1])
    const pay = /^Payment of ([\d.,]+): (.+)$/s.exec(m[2])
    return pay ? `${first} ${t(`${K}paymentOf`, { amount: iso(pay[1]), said: inner(pay[2]) })}` : `${first} ${inner(m[2])}`
  }

  // what the HRMS says of SIS's answer (the send log, a check)
  m = /^SIS checked booking (\S+) and found nothing wrong \(a check: nothing was saved\)\.$/.exec(text)
  if (m) return t(`${K}checkOk`, { ref: iso(m[1]) })
  m = /^SIS already has booking (\S+) \((\S+)\) \(a check: nothing was saved\)\.$/.exec(text)
  if (m) return t(`${K}checkAlready`, { ref: iso(m[1]), number: iso(m[2]) })
  m = /^SIS already has booking (\S+) \(a check: nothing was saved\)\.$/.exec(text)
  if (m) return t(`${K}checkAlreadyNoNumber`, { ref: iso(m[1]) })
  m = /^SIS's answer left out booking (\S+)\. Nothing was saved\.$/.exec(text)
  if (m) return t(`${K}leftOut`, { ref: iso(m[1]) })
  m = /^SIS did not save booking (\S+) and gave no reason\.$/.exec(text)
  if (m) return t(`${K}notSavedNoReason`, { ref: iso(m[1]) })
  m = /^SIS says it SAVED booking (\S+) during a check \(dry run\): look in SIS before sending it again\.$/.exec(text)
  if (m) return t(`${K}checkSaved`, { ref: iso(m[1]) })
  m = /^SIS \((.+?)\) answered without saying whether it saved booking (\S+) \(its answer has no "saved"\)\.$/.exec(text)
  if (m) return t(`${K}noSaved`, { host: iso(m[1]), ref: iso(m[2]) })
  m = /^SIS \((.+?)\) answered without the payment's number for booking (\S+): it may have recorded it\.$/.exec(text)
  if (m) return t(`${K}payNoNumber`, { host: iso(m[1]), ref: iso(m[2]) })
  m = /^SIS \((.+?)\) answered the cancel of booking (\S+) without its invoice number: it may have cancelled it\.$/.exec(text)
  if (m) return t(`${K}cancelNoNumber`, { host: iso(m[1]), ref: iso(m[2]) })
  m = /^SIS does not know (.+?) \(it answered "not found"(?:: (.+))?\)\. Check the booking in SIS\.$/s.exec(text)
  if (m) return m[2] ? t(`${K}unknownSisSays`, { what: what(m[1], t), sisText: iso(m[2]) }) : t(`${K}unknown`, { what: what(m[1], t) })
  m = /^SIS refused: (.+)$/s.exec(text)
  if (m) return t(`${K}refused`, { sisText: iso(m[1]) })

  // refusals of Send again (409)
  m = /^This booking was made before bookings were sent to SIS \(from (.+?)\): it is not sent\.$/.exec(text)
  if (m) return t(`${K}sendNotIncluded`, day(m[1]))
  m = /^SIS may still be saving the last attempt\. Send again after (\d{1,2}:\d{2}) \(UTC\): SIS never takes a booking twice\.$/.exec(text)
  if (m) return t(`${K}sendWait`, { time: iso(m[1]) })
  m = /^Answer lost: check the payment of ([\d.,]+) (\S+) \(Whish · (.+?)\) in SIS before sending it again\.$/.exec(text)
  if (m) return t(`${K}sendLostWhish`, { amount: iso(`${m[1]} ${m[2]}`), number: iso(m[3]) })
  m = /^Answer lost: check the payment of ([\d.,]+) (\S+) in SIS before sending it again\.$/.exec(text)
  if (m) return t(`${K}sendLost`, { amount: iso(`${m[1]} ${m[2]}`) })
  m = /^Nothing to send: booking (\S+) is in SIS with every payment\.$/.exec(text)
  if (m) return t(`${K}sendNothing`, { ref: iso(m[1]) })

  // the Whish number (the payment form, the refund dialog)
  m = /^This Whish transaction number is already recorded on booking (\S+) \((payment|refund) of ([\d.,]+) (\S+) on (.+?)\)\.$/.exec(text)
  if (m)
    return t(m[2] === 'refund' ? `${K}whishTakenRefund` : `${K}whishTaken`, { ref: iso(m[1]), amount: iso(`${m[3]} ${m[4]}`), ...day(m[5]) })

  // Settings > SIS link > Bookings
  m = /^Saved\. Bookings created from (.+?) are sent to SIS\.$/.exec(text)
  if (m) return t(`${K}savedOn`, day(m[1]))
  m = /^This (HRMS branch|room|payment method) does not exist: (\d+)\. Reload the page\.$/.exec(text)
  if (m) return t(`${K}${m[1] === 'room' ? 'unknownRoom' : m[1] === 'payment method' ? 'unknownMethod' : 'unknownBranch'}`, { id: iso(m[2]) })

  // a sentence the HRMS ends with its own retry: the reason is worded on its own
  m = /^(.+) The HRMS tries again in a few minutes\.$/s.exec(text)
  if (m) return t(`${K}retryFewMinutes`, { why: inner(m[1]) })
  m = /^(.+) The HRMS tries again in a minute\.$/s.exec(text)
  if (m) return t(`${K}retryMinute`, { why: inner(m[1]) })

  return null
}
