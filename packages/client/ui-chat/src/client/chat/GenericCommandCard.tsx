import { memo } from 'react'
import type { ChatViewSlotProps, CommandRowOwnerProps } from '../contract/slots.ts'
import { CommandStatusRow } from './CommandStatusRow.tsx'

/** Card props: the owner payload plus the render site's locale seat (plain prop). */
export interface GenericCommandCardProps extends CommandRowOwnerProps {
  t: ChatViewSlotProps['t']
  /** Command-specific running copy; absent uses the generic command label. */
  runningSummary?: string | undefined
}

const AUTO_EXPAND_COMMANDS = new Set(['btw', 'recap', 'ps', 'skills', 'learn', 'artifact', 'add-dir'])

/**
 * Render a command summary and its lazily mounted output.
 * @param props - command, locale, and optional running label.
 * @returns the command disclosure.
 */
export const GenericCommandCard = memo(function GenericCommandCard({ node, t, runningSummary }: GenericCommandCardProps) {
  const text = node.outcome?.text
  const summary = node.outcome === null
    ? runningSummary ?? t('command.running')
    : text ?? (node.outcome.kind === 'error' ? t('command.failed') : t('command.done'))
  // The summary already carries the settlement text, so the title is the bare
  // command name.
  const title = node.name ?? t('command.title')
  const state = node.outcome === null ? 'running' : node.outcome.kind === 'error' ? 'error' : 'ok'
  const body = text !== undefined && text.length > 0 ? text : null
  const defaultExpanded = node.name != null && AUTO_EXPAND_COMMANDS.has(node.name)
  return <CommandStatusRow title={title} state={state} summary={summary} body={body} defaultExpanded={defaultExpanded} t={t} />
})
