import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { ActionIcon, Loader, Select } from '@mantine/core'
import { IconRefresh } from '@tabler/icons-react'
import { getErrorMessage } from '../../api/errorMessage'
import { beirutToday, DateRangeField } from '../../components/DateRangeField'
import { useDateRangeParams } from '../../components/useDateRangeParams'
import { PageHelp } from '../../components/PageHelp'
import { feedbackService } from '../../services/feedbackService'
import type { FeedbackList, FeedbackSummary } from '../../types/feedback'
import {
  averageText,
  feedbackQuery,
  feedbackText,
  MAX_PERIOD_DAYS,
  monthOf,
  periodProblem,
  sourceOf,
  spreadQuery,
  STAR_VALUES,
  starBars,
  starGlyphs,
  starsOf,
  UNKNOWN_SOURCE,
  whenText,
} from './feedbackRules'
import './bookings.css'
import './feedback.css'

/** The Select's "no narrowing" value: never a source, whose letters are a-z, 0-9, - and _ only. */
const ALL = '*'

/**
 * TABLE FEEDBACK (script 132, permission FEEDBACK_VIEW) — what guests answered to "How was your visit?" on the QR card
 * at their table: one to five stars and, if they liked, a line of text. Anonymous by design: the website sends no name
 * and no phone, and the API never hands out the hash it keeps of the guest's address.
 *
 * THE SUMMARY IS THE SERVER'S, over the whole filtered period: the list shows at most the newest 2000 answers, and a
 * count or an average worked out from the rows on screen would quietly leave the rest out. A tap on a bar of the
 * distribution narrows the list to that many stars; a second tap shows all again. THE BARS THEMSELVES IGNORE THE STARS
 * FILTER (spreadQuery): they are that filter, and drawn from a filtered answer they said 0 for every other number of
 * stars. With a stars filter the page asks the server twice, the list and its count with it, the bars without it.
 *
 * The period, the source and the stars live in the address (?from=&to=&source=&stars=), so a filtered view survives a
 * reload and can be sent to somebody. The period opens on this month of Beirut's calendar.
 */
export default function FeedbackPage() {
  const { t } = useTranslation()

  const defaultRange = useMemo(() => monthOf(beirutToday()), [])
  const { from, to, setRange } = useDateRangeParams(defaultRange)
  const [params, setParams] = useSearchParams()
  const source = sourceOf(params.get('source'))
  const stars = starsOf(params.get('stars'))

  /** Sets or removes one narrowing in the address; replace, not push, like the period. */
  const setParam = useCallback(
    (name: 'source' | 'stars', value: string | null) => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current)
          if (value == null) next.delete(name)
          else next.set(name, value)
          return next
        },
        { replace: true },
      )
    },
    [setParams],
  )

  const problem = periodProblem(from, to)
  const query = problem || !from || !to ? null : feedbackQuery({ from, to, source, stars })

  /* What the server last answered, and for which question: "loading" is simply "the answer on screen is not the answer
     to what is being asked now", as on the Payments page. */
  const [answer, setAnswer] = useState<{ key: string; list: FeedbackList | null; error: string | null } | null>(null)
  const [knownSources, setKnownSources] = useState<string[]>([])
  const [reloads, setReloads] = useState(0)
  const question = `${query}|${reloads}`

  /* The bars' answer: the period and place without the stars filter, and which question it answers. A list asked with no
     stars filter is that answer too, so tapping a bar asks nothing more for the bars. */
  const barsQuery = problem || !from || !to ? null : spreadQuery({ from, to, source, stars })
  const barsQuestion = `${barsQuery}|${reloads}`
  const [spread, setSpread] = useState<{ key: string; byStars: FeedbackSummary['byStars'] | null } | null>(null)

  useEffect(() => {
    if (!query) return
    // Only the newest answer is shown: a slow earlier one must not overwrite it.
    let stale = false
    feedbackService
      .list(query)
      .then((list) => {
        if (stale) return
        setAnswer({ key: question, list, error: null })
        setKnownSources(list.sources ?? [])
        if (!new URLSearchParams(query).has('stars')) setSpread({ key: question, byStars: list.summary?.byStars ?? null })
      })
      .catch((err) => {
        // No list under an error: rows of another filter would read as the answer to this one.
        if (!stale) setAnswer({ key: question, list: null, error: getErrorMessage(err) })
      })
    return () => {
      stale = true
    }
  }, [query, question])

  /* With a stars filter, the bars ask on their own (unless the answer is already here, from before the tap). */
  const barsOwnCall = barsQuery != null && barsQuery !== query && spread?.key !== barsQuestion
  useEffect(() => {
    if (!barsOwnCall || !barsQuery) return
    let stale = false
    feedbackService
      .list(barsQuery)
      .then((list) => {
        if (!stale) setSpread({ key: barsQuestion, byStars: list.summary?.byStars ?? null })
      })
      .catch(() => {
        // The list's own call says what went wrong; the bars just show no counts.
        if (!stale) setSpread({ key: barsQuestion, byStars: null })
      })
    return () => {
      stale = true
    }
  }, [barsOwnCall, barsQuery, barsQuestion])

  const current = query && answer?.key === question ? answer : null
  const loading = query != null && current == null
  /* While the next answer loads, the last one stays on screen, dimmed, instead of the page jumping to a spinner on every
     tap of a filter; a refusal shows no list at all. */
  const list = current ? current.list : loading ? (answer?.list ?? null) : null
  const error = current?.error ?? null

  /* The sources stay offered while the next answer loads (knownSources, kept from the last answer); one named in the
     address is offered even before it has arrived, or when nothing was ever stored under it, so the Select never shows
     a blank. */
  const sourceName = (value: string) => (value === UNKNOWN_SOURCE ? t('feedback.sourceUnknown') : value)
  const sourceOptions = [
    { value: ALL, label: t('feedback.filter.allSources') },
    ...[...new Set([...knownSources, ...(source ? [source] : [])])].map((value) => ({ value, label: sourceName(value) })),
  ]
  const starOptions = [
    { value: ALL, label: t('feedback.filter.allStars') },
    ...STAR_VALUES.map((value) => ({ value: String(value), label: t('feedback.starsLabel', { stars: value }) })),
  ]

  const summary = list?.summary ?? null
  const average = averageText(summary?.average)
  /* The last bars stay on screen, dimmed, while the next ones load, like the list; none yet (a page opened with a stars
     filter) shows dashes rather than five zeros. */
  const barsKnown = spread?.byStars != null
  const barsLoading = barsOwnCall && !loading   // the list's own wait already dims the whole area
  const bars = starBars(spread?.byStars)
  const items = list?.items ?? []

  return (
    <div className="fb-page">
      <div className="page-head">
        <div>
          <h1 className="page-title">{t('feedback.title')}</h1>
          <p className="page-subtitle">{t('feedback.subtitle')}</p>
        </div>
        <div className="page-head-actions">
          <ActionIcon
            variant="default"
            size="lg"
            title={t('common.refresh')}
            aria-label={t('common.refresh')}
            onClick={() => setReloads((count) => count + 1)}
            disabled={query == null}
          >
            <IconRefresh size={18} />
          </ActionIcon>
        </div>
      </div>

      <PageHelp>{t('feedback.help')}</PageHelp>

      {/* ── filters ── */}
      <div className="bk-toolbar fb-toolbar">
        <div className="form-field">
          <span className="form-label">{t('common.period')}</span>
          <DateRangeField
            from={from}
            to={to}
            defaultFrom={defaultRange.from}
            defaultTo={defaultRange.to}
            onChange={setRange}
            w={240}
          />
        </div>

        <div className="form-field">
          <label className="form-label" htmlFor="fb-source">
            {t('feedback.filter.source')}
          </label>
          <Select
            id="fb-source"
            value={source ?? ALL}
            onChange={(value) => setParam('source', value == null || value === ALL ? null : value)}
            data={sourceOptions}
            allowDeselect={false}
            w={190}
          />
        </div>

        <div className="form-field">
          <label className="form-label" htmlFor="fb-stars">
            {t('feedback.filter.stars')}
          </label>
          <Select
            id="fb-stars"
            value={stars == null ? ALL : String(stars)}
            onChange={(value) => setParam('stars', value == null || value === ALL ? null : value)}
            data={starOptions}
            allowDeselect={false}
            w={190}
          />
        </div>
      </div>

      {problem === 'tooLong' && (
        <div className="alert alert--warning" role="alert">
          {t('feedback.periodTooLong', { max: MAX_PERIOD_DAYS })}
        </div>
      )}

      {error && (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      )}

      <div className="fb-results" aria-busy={loading}>
        {/* ── what the period came to ── */}
        {summary && (
          <div className="fb-tiles">
            <div className="fb-tile">
              <div className="fb-tile-label">{t('feedback.summary.count')}</div>
              <div className="fb-tile-value">{summary.count}</div>
              <div className="fb-tile-note">{t('feedback.summary.countNote')}</div>
            </div>

            <div className="fb-tile">
              <div className="fb-tile-label">{t('feedback.summary.average')}</div>
              <div className="fb-tile-value">
                {average ?? t('common.dash')}
                {average && (
                  <span className="fb-tile-star" aria-hidden="true">
                    {' '}★
                  </span>
                )}
              </div>
              <div className="fb-tile-note">
                {average ? t('feedback.summary.outOfFive') : t('feedback.summary.noAverage')}
              </div>
            </div>

            <div className="fb-tile fb-tile--wide" aria-busy={barsLoading}>
              <div className="fb-tile-label" id="fb-bars-title">
                {t('feedback.summary.distribution')}
              </div>
              <ul className={stars != null ? 'fb-bars fb-bars--filtered' : 'fb-bars'} aria-labelledby="fb-bars-title">
                {bars.map((bar) => (
                  <li key={bar.stars}>
                    <button
                      type="button"
                      className="fb-bar"
                      aria-pressed={stars === bar.stars}
                      title={stars === bar.stars ? t('feedback.summary.barShowAll') : t('feedback.summary.barOnly')}
                      onClick={() => setParam('stars', stars === bar.stars ? null : String(bar.stars))}
                    >
                      {/* The sentence is for a screen reader; the row below it is the picture of the same thing. */}
                      <span className="fb-visually-hidden">
                        {barsKnown
                          ? t('feedback.summary.barLabel', { stars: bar.stars, reviews: bar.count, percent: bar.percent })
                          : t('feedback.starsLabel', { stars: bar.stars })}
                      </span>
                      <span className="fb-bar-stars" aria-hidden="true">
                        {bar.stars} ★
                      </span>
                      <span className="fb-bar-track" aria-hidden="true">
                        <span className="fb-bar-fill" style={{ inlineSize: `${bar.percent}%` }} />
                      </span>
                      <span className="fb-bar-count" aria-hidden="true">
                        {barsKnown ? bar.count : t('common.dash')}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <div className="fb-tile-note">{t('feedback.summary.distributionNote')}</div>
            </div>
          </div>
        )}

        {list?.truncated && (
          <div className="alert alert--warning" role="note">
            {t('feedback.truncated', { shown: items.length, total: summary?.count ?? items.length })}
          </div>
        )}

        {/* ── the answers ── */}
        {loading && !list ? (
          <div className="page-loading">
            <Loader size={40} />
          </div>
        ) : list == null ? null : items.length === 0 ? (
          <div className="card">
            <div className="empty-hint">
              <div className="empty-hint-main">{t('feedback.empty')}</div>
              {source != null || stars != null ? t('feedback.emptyFiltered') : t('feedback.emptyHint')}
            </div>
          </div>
        ) : (
          <div className="card fb-list">
            <table className="fb-table">
              <thead>
                <tr>
                  <th>{t('feedback.col.when')}</th>
                  <th>{t('feedback.col.stars')}</th>
                  <th>{t('feedback.col.text')}</th>
                  <th>{t('feedback.col.source')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const text = feedbackText(item.text)
                  const label = t('feedback.starsLabel', { stars: item.stars })
                  return (
                    <tr key={item.id}>
                      <td className="fb-when">{whenText(item.createdUtc) ?? t('common.dash')}</td>
                      <td>
                        <span className="fb-stars" role="img" aria-label={label} title={label}>
                          {starGlyphs(item.stars)}
                        </span>
                      </td>
                      <td className="fb-text-cell">
                        {text ? (
                          // A guest writes in Arabic or in English: each line takes its own direction.
                          <span className="fb-text" dir="auto">
                            {text}
                          </span>
                        ) : (
                          <span className="fb-muted" title={t('feedback.noText')}>
                            {t('common.dash')}
                            <span className="fb-visually-hidden">{t('feedback.noText')}</span>
                          </span>
                        )}
                      </td>
                      <td className="fb-source">
                        <bdi>{sourceName(item.source)}</bdi>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <div className="hint fb-count">{t('feedback.shown', { shown: items.length })}</div>
          </div>
        )}
      </div>
    </div>
  )
}
