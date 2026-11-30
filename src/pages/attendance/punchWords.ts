/**
 * The words of script 131's screens in the app's language: punchPlacement.ts's pure sentences, fed with i18next, the
 * reader's locale and the app's minutes format. Kept apart from punchPlacement.ts so that file stays readable by Node
 * alone (`npm test`).
 */
import { currentLocale } from '../../i18n'
import { t as translate } from '../../i18n/t'
import { getErrorMessage } from '../../api/errorMessage'
import { formatMinutes, statusText } from './attendanceFormat'
import { punchDay, punchDayShort, punchServerWords } from './punchPlacement'
import type { PreviewFormat, PunchWords, Translate } from './punchPlacement'

/** PunchWords for the current language (`t` from useTranslation inside a component, else the live instance). */
export function punchWords(t: Translate = translate): PunchWords {
  const locale = currentLocale()
  return {
    t,
    day: (day) => punchDay(day, locale),
    shortDay: (day) => punchDayShort(day, locale),
    minutes: (minutes) => formatMinutes(minutes),
    locale,
  }
}

/** The preview's formatters: PunchWords plus a status and an anomaly type in words. */
export function previewFormat(t: Translate = translate): PreviewFormat {
  return {
    ...punchWords(t),
    status: (status) => statusText(status),
    anomaly: (type) => t(`attendance.anomalies.type.${type}`, { defaultValue: type }),
  }
}

/**
 * A refusal in the reader's words: script 131's sentences translated (punchServerText), any other server sentence as
 * written, a 403 as the app's one sentence (getErrorMessage).
 */
export function punchRefusal(error: unknown, t: Translate = translate): string {
  const message = getErrorMessage(error)
  return punchServerWords(message, punchWords(t))
}
