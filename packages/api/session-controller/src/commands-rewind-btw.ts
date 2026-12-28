/** Built-in `/rewind` and `/btw` slash commands registered by SessionController. */

import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { CommandDefinitionId, CommandInvocation, CommandResult } from '@deepseek-ai/dsh-commands'
import { createUserMessage, type ContentBlock, type RequestMessage, type UserMessage } from '@deepseek-ai/dsh-llm'
import { SessionLogOffset, type SessionEvent, type SessionId } from '@deepseek-ai/dsh-session'
import type { SessionForkValue } from './types.ts'
import type { ForkPlanner } from './commands.ts'
import { registerExtendedCommands } from './commands-extended.ts'

const REWIND_USAGE = 'Usage: /rewind [turns] (positive integer, default: 1)'
const BTW_USAGE = 'Usage: /btw <question>'

const BTW_SYSTEM_PROMPT = 'Answer the user\'s brief side question concisely using the conversation context. Do not assume tools are available.'
const BTW_MAX_TOKENS = 1024
const BTW_MAX_HISTORY_MESSAGES = 40

/** Read text-bearing user and assistant messages from a session's events for ephemeral `/btw` context. */
function buildBtwHistory(events: readonly SessionEvent[]): RequestMessage[] {
  const history: RequestMessage[] = []
  for (const event of events) {
    if (event.type === 'user/message' && event.surfaceOp === 'append') {
      const text = extractText(event.data.content)
      if (text.length > 0) {
        history.push({ role: 'user', content: [{ type: 'text', text }] })
      }
    } else if (event.type === 'assistant/message') {
      const text = extractText(event.data.message.content)
      if (text.length > 0) {
        history.push({ ...event.data.message, content: [{ type: 'text', text }] })
      }
    }
  }
  return history.length > BTW_MAX_HISTORY_MESSAGES
    ? history.slice(history.length - BTW_MAX_HISTORY_MESSAGES)
    : history
}

function extractText(content: string | readonly ContentBlock[]): string {
  if (typeof content === 'string') return content.trim()
  const parts: string[] = []
  for (const block of content) {
    if (block.type === 'text' && block.text.trim().length > 0) {
      parts.push(block.text.trim())
    }
  }
  return parts.join('\n')
}

async function readSessionEvents(ctx: Context, sessionId: SessionId): Promise<readonly SessionEvent[]> {
  using source = await ctx.sessionQuery.observeSession(sessionId)
  return source.data.readEvents(SessionLogOffset(0), SessionLogOffset(source.cursor + 1))
}

async function executeRewind(
  ctx: Context,
  invocation: CommandInvocation,
  forkSession: (sessionId: SessionId, plan: ForkPlanner) => Promise<SessionForkValue>,
): Promise<CommandResult> {
  const raw = invocation.rawInput.trim()
  let turns = 1
  if (raw.length > 0) {
    if (!/^[1-9]\d*$/u.test(raw)) {
      return { kind: 'error', text: REWIND_USAGE }
    }
    turns = Number(raw)
    if (!Number.isSafeInteger(turns) || turns < 1) {
      return { kind: 'error', text: REWIND_USAGE }
    }
  }

  const events = await readSessionEvents(ctx, invocation.agent.session.id)
  const userMessages = events.filter(
    (event): event is SessionEvent & { type: 'user/message'; data: UserMessage } =>
      event.type === 'user/message' && event.surfaceOp === 'append',
  )
  if (userMessages.length === 0) {
    return { kind: 'error', text: 'Nothing to rewind: this session has no user messages yet.' }
  }
  if (turns > userMessages.length) {
    return {
      kind: 'error',
      text: `Cannot rewind ${String(turns)} turn(s): only ${String(userMessages.length)} user message(s) exist.`,
    }
  }

  const target = userMessages[userMessages.length - turns]
  if (target === undefined) {
    return { kind: 'error', text: 'Could not locate the rewind target message.' }
  }

  try {
    const created = await forkSession(invocation.agent.session.id, () => ({
      cut: { kind: 'message-before', messageId: target.data.id },
      meta: { origin: 'rewind', parentSession: invocation.agent.session.id },
    }))
    const label = turns === 1 ? '1 message' : `${String(turns)} messages`
    return {
      kind: 'success',
      text: `Rewound ${label} into session ${created.sessionId}. Open it from the sidebar to continue from before that point.`,
    }
  } catch (error: unknown) {
    return { kind: 'error', text: `Rewind failed: ${error instanceof Error ? error.message : String(error)}` }
  }
}

async function executeBtw(ctx: Context, invocation: CommandInvocation): Promise<CommandResult> {
  const question = invocation.rawInput.trim()
  if (question.length === 0) {
    return { kind: 'error', text: BTW_USAGE }
  }

  const selected = invocation.agent.model.current() ?? ctx.agentDefaultModel.currentSelection()
  const events = await readSessionEvents(ctx, invocation.agent.session.id)
  const messages: RequestMessage[] = [
    ...buildBtwHistory(events),
    { role: 'user', content: [{ type: 'text', text: question }] },
  ]

  let answer = ''
  try {
    for await (const chunk of ctx.llm.stream({
      provider: selected.provider,
      model: selected.model,
      ...(selected.reasoningEffort === undefined ? {} : { reasoningEffort: selected.reasoningEffort }),
      system: BTW_SYSTEM_PROMPT,
      messages,
      maxTokens: BTW_MAX_TOKENS,
      signal: invocation.signal,
    })) {
      if (chunk.type === 'text-delta') answer += chunk.text
    }
  } catch (error: unknown) {
    if (invocation.signal.aborted) {
      return { kind: 'error', text: 'Side question cancelled.' }
    }
    return { kind: 'error', text: `Side question failed: ${error instanceof Error ? error.message : String(error)}` }
  }

  const trimmed = answer.trim()
  return {
    kind: 'success',
    text: trimmed.length > 0 ? trimmed : '(No text returned.)',
  }
}

function parseSingleBrowserUrl(raw: string): string | undefined {
  const trimmed = raw.trim()
  if (trimmed.length === 0 || /\s/u.test(trimmed)) return undefined
  const candidate = /^[a-z][a-z0-9+.-]*:/iu.test(trimmed) ? trimmed : `https://${trimmed}`
  try {
    const parsed = new URL(candidate)
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password) {
      return undefined
    }
    return parsed.href
  } catch {
    return undefined
  }
}

function executeBrowser(invocation: CommandInvocation): CommandResult {
  const trimmed = invocation.rawInput.trim()
  if (trimmed.length === 0) {
    return { kind: 'success', text: 'Opening browser tab.' }
  }
  const singleUrl = parseSingleBrowserUrl(trimmed)
  if (singleUrl !== undefined) {
    return { kind: 'success', text: `Opening ${singleUrl} in browser.` }
  }
  if (/^[a-z][a-z0-9+.-]*:/iu.test(trimmed) && !/\s/u.test(trimmed)) {
    return { kind: 'error', text: 'Only http:// and https:// URLs without credentials are supported.' }
  }
  const browserPrompt = [
    'Use browser automation tools (Chrome DevTools MCP, Playwright MCP, or Stagehand if available) to complete this browser task.',
    'If no interactive browser tool is mounted in this session, say so clearly and fall back to web_fetch when possible.',
    'Report what you did and what you found concisely.',
    '',
    `Task: ${trimmed}`,
  ].join('\n')
  invocation.agent.followup(createUserMessage({
    content: [{ type: 'text', text: browserPrompt }],
    source: { kind: 'user' },
  }))
  return {
    kind: 'success',
    text: `Started browser task: ${trimmed}`,
  }
}

/**
 * Register `/rewind`, `/btw`, and `/browser` when the Host command registry is mounted.
 * @param ctx - SessionController context.
 * @param forkSession - SessionController's existing fork entrypoint.
 */
export function registerRewindAndBtwCommands(
  ctx: Context,
  forkSession: (sessionId: SessionId, plan: ForkPlanner) => Promise<SessionForkValue>,
): void {
  ctx.inject(['commands'], (cmdCtx) => {
    cmdCtx.effect(() => cmdCtx.commands.register({
      definitionId: brandString<CommandDefinitionId>('@deepseek-ai/dsh-command-rewind'),
      name: 'rewind',
      description: 'Rewind the conversation N messages back into a new session',
      input: { hint: '[turns] (default: 1)' },
      handler: invocation => executeRewind(ctx, invocation, forkSession),
    }), 'session-controller: /rewind command')
    cmdCtx.effect(() => cmdCtx.commands.register({
      definitionId: brandString<CommandDefinitionId>('@deepseek-ai/dsh-command-btw'),
      name: 'btw',
      description: 'Ask a quick side question without adding it to the chat history',
      input: { hint: '<question>' },
      handler: invocation => executeBtw(ctx, invocation),
    }), 'session-controller: /btw command')
    cmdCtx.effect(() => cmdCtx.commands.register({
      definitionId: brandString<CommandDefinitionId>('@deepseek-ai/dsh-command-browser'),
      name: 'browser',
      description: 'Open the built-in browser or run an agentic browser task',
      input: { hint: '[url | task]' },
      handler: invocation => executeBrowser(invocation),
    }), 'session-controller: /browser command')
  })
  registerExtendedCommands(ctx)
}
