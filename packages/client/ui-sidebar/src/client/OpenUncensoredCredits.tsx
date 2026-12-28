/** Compact OpenUncensored prepaid credits indicator backed by the Host `/openuncensored/credits` route. */
import { useCallback, useEffect, useState } from 'react'
import clsx from 'clsx'
import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SidebarKey } from './locales.ts'
import css from './OpenUncensoredCredits.module.css'

const CREDITS_ENDPOINT = '/openuncensored/credits'
const REFRESH_INTERVAL_MS = 60_000

interface CreditsSnapshot {
  readonly remainingUsd: number
  readonly balanceUsd: number
  readonly pendingUsageUsd: number
  readonly currency: string
  readonly topUpUrl: string
}

type CreditsState =
  | { readonly kind: 'hidden' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly data: CreditsSnapshot }
  | { readonly kind: 'error' }

function formatUsd(value: number): string {
  const fixed = Math.abs(value) < 0.1 && value !== 0 ? value.toFixed(3) : value.toFixed(2)
  return `$${fixed}`
}

function interpolate(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/gu, (match, name: string) => values[name] ?? match)
}

function isCreditsSnapshot(value: unknown): value is CreditsSnapshot {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return typeof record.remainingUsd === 'number'
    && typeof record.balanceUsd === 'number'
    && typeof record.pendingUsageUsd === 'number'
    && typeof record.currency === 'string'
    && typeof record.topUpUrl === 'string'
    && record.topUpUrl.startsWith('https://')
}

export interface OpenUncensoredCreditsProps {
  readonly wide: boolean
  readonly t: (key: SidebarKey) => string
}

/**
 * Display remaining prepaid OpenUncensored credits in the sidebar footer.
 * Renders nothing when no `ou-` API key is configured on the Host.
 */
export function OpenUncensoredCredits({ wide, t }: OpenUncensoredCreditsProps) {
  const [state, setState] = useState<CreditsState>({ kind: 'loading' })
  const [refreshing, setRefreshing] = useState(false)

  const refresh = useCallback(async (signal?: AbortSignal): Promise<void> => {
    setRefreshing(true)
    try {
      const response = await fetch(CREDITS_ENDPOINT, {
        credentials: 'same-origin',
        cache: 'no-store',
        ...(signal === undefined ? {} : { signal }),
      })
      if (signal?.aborted) return
      if (response.status === 204 || response.status === 404) {
        setState({ kind: 'hidden' })
        return
      }
      if (!response.ok) {
        setState(previous => previous.kind === 'ready' ? previous : { kind: 'error' })
        return
      }
      const data: unknown = await response.json()
      if (signal?.aborted) return
      if (!isCreditsSnapshot(data)) {
        setState(previous => previous.kind === 'ready' ? previous : { kind: 'error' })
        return
      }
      setState({ kind: 'ready', data })
    } catch {
      if (signal?.aborted) return
      setState(previous => previous.kind === 'ready' ? previous : { kind: 'error' })
    } finally {
      if (!signal?.aborted) setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void refresh(controller.signal)
    const timer = window.setInterval(() => {
      void refresh(controller.signal)
    }, REFRESH_INTERVAL_MS)
    const onFocus = (): void => {
      void refresh(controller.signal)
    }
    window.addEventListener('focus', onFocus)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [refresh])

  if (state.kind === 'hidden' || state.kind === 'loading') return null

  const amountText = state.kind === 'ready' ? formatUsd(state.data.remainingUsd) : '—'
  const lowBalance = state.kind === 'ready' && state.data.remainingUsd < 0.5
  const tooltip = state.kind === 'ready'
    ? interpolate(t('credits.tooltip'), {
      balance: formatUsd(state.data.balanceUsd),
      pending: formatUsd(state.data.pendingUsageUsd),
    })
    : t('credits.unavailable')

  return (
    <div className={clsx(css.row, !wide && css.collapsed)}>
      <Tooltip label={tooltip} side={wide ? 'top' : 'right'} delayMs={300} portal>
        <button
          type="button"
          className={clsx(css.button, lowBalance && css.low)}
          disabled={refreshing}
          aria-label={refreshing ? t('credits.refreshing') : tooltip}
          onClick={() => { void refresh() }}
        >
          {wide && <span className={css.label}>{t('credits.label')}</span>}
          <span className={css.amount}>{amountText}</span>
        </button>
      </Tooltip>
      {wide && state.kind === 'ready' && (
        <a
          className={css.topUp}
          href={state.data.topUpUrl}
          target="_blank"
          rel="noreferrer noopener"
          aria-label={t('credits.topUp')}
          title={t('credits.topUp')}
        >
          +
        </a>
      )}
    </div>
  )
}
