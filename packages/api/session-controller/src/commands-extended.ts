/** Extended slash commands: `/ps`, `/stop`, `/add-dir`, `/artifact`, `/recap`, `/learn`, and `/skills`. */

import { execFile } from 'node:child_process'
import { mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import * as path from 'node:path'
import { promisify } from 'node:util'
import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { CommandDefinitionId, CommandInvocation, CommandResult } from '@deepseek-ai/dsh-commands'
import type { ContentBlock, RequestMessage } from '@deepseek-ai/dsh-llm'
import { SessionLogOffset, type SessionEvent, type SessionId } from '@deepseek-ai/dsh-session'
import { isSkillName, type SkillSummary } from '@deepseek-ai/dsh-skill'
import type {} from '@deepseek-ai/dsh-agent-preset-registry/types'
import type {} from '@deepseek-ai/dsh-subagent'
import type {} from '@deepseek-ai/dsh-working-directory'
import type {} from '@deepseek-ai/dsh-workspace'

const execFileAsync = promisify(execFile)

interface JobViewLike {
  readonly id: string
  readonly kind: string
  readonly label: string
  readonly status: 'running' | 'stopping' | 'completed' | 'killed' | 'failed'
  readonly progress?: string
  readonly detail?: string
  readonly exitCode?: number
  readonly startedAt: number
  readonly finishedAt?: number
}

interface JobsRegistryLike {
  list(caller?: SessionId): readonly JobViewLike[]
  kill(id: string, caller?: SessionId, reason?: string): 'requested' | 'already-finished'
}

interface StoredArtifact {
  readonly id: string
  readonly title: string
  readonly kind: 'plan' | 'diff' | 'report' | 'note'
  readonly createdAt: string
  readonly markdown: string
}

const RECAP_SYSTEM_PROMPT = [
  'Create a concise "Where we left off" recap card in Markdown.',
  'Include short sections: **Goal**, **Completed**, **Modified files**, and **Next steps**.',
  'Stay strictly grounded in the provided conversation and file list. Keep it scannable and under 300 words.',
].join(' ')

const LEARN_SYSTEM_PROMPT = [
  'Write a reusable DeepSeek Harness skill file (SKILL.md) with YAML frontmatter containing `name` and `description`, followed by concise, actionable Markdown instructions.',
  'Output ONLY the raw SKILL.md content starting with `---` (no outer code fences).',
].join(' ')

function getJobsRegistry(ctx: Context): JobsRegistryLike | undefined {
  const candidate = ctx.reflect.get('jobs')
  if (candidate === null || typeof candidate !== 'object') return undefined
  if (typeof candidate.list !== 'function' || typeof candidate.kill !== 'function') return undefined
  return candidate
}

function resolveDshHomeDir(): string {
  const envHome = process.env.DSH_HOME?.trim()
  return envHome && envHome.length > 0 ? envHome : path.join(homedir(), '.dsh')
}

function safeSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/gu, '_')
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

function formatDurationMs(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  if (seconds < 60) return `${String(seconds)}s`
  const minutes = Math.floor(seconds / 60)
  const remSeconds = seconds % 60
  return `${String(minutes)}m${String(remSeconds)}s`
}

async function executePs(ctx: Context, invocation: CommandInvocation): Promise<CommandResult> {
  const sessionId = invocation.agent.session.id
  const now = Date.now()
  const lines: string[] = []

  const jobsService = getJobsRegistry(ctx)
  const jobs = jobsService ? jobsService.list(sessionId) : []
  lines.push('### Shell & background jobs')
  if (jobs.length === 0) {
    lines.push('_None_')
  } else {
    for (const job of jobs) {
      const elapsed = formatDurationMs((job.finishedAt ?? now) - job.startedAt)
      const extra = [
        job.progress,
        job.detail,
        job.exitCode === undefined ? undefined : `exit ${String(job.exitCode)}`,
      ].filter((part): part is string => part !== undefined && part.length > 0).join(' · ')
      const suffix = extra.length > 0 ? ` — ${extra}` : ''
      lines.push(`- \`${job.id}\` **[${job.status}]** (${job.kind}, ${elapsed}) ${job.label}${suffix}`)
    }
  }

  lines.push('')
  lines.push('### Subagents')
  const subagents = ctx.get('subagents')
  if (subagents === undefined) {
    lines.push('_Subagent runtime not mounted_')
  } else {
    const root = subagents.rootOf(invocation.agent)
    const descendants = await subagents.listDescendants(root.id, invocation.signal)
    if (descendants.length === 0) {
      lines.push('_None_')
    } else {
      for (const entry of descendants) {
        const liveAgent = ctx.agents.get(entry.id)
        const state = liveAgent !== undefined ? 'live' : 'idle/stopped'
        const displayName = entry.path ?? entry.id
        const label = 'label' in entry && typeof entry.label === 'string' && entry.label.length > 0
          ? ` — ${entry.label}`
          : ''
        lines.push(`- \`${displayName}\` (\`${entry.id}\`) **[${state}]**${label}`)
      }
    }
  }

  lines.push('')
  lines.push('Use `/stop <id | name | all>` to stop a running job or subagent.')
  return { kind: 'success', text: lines.join('\n') }
}

async function executeStop(ctx: Context, invocation: CommandInvocation): Promise<CommandResult> {
  const target = invocation.rawInput.trim()
  if (target.length === 0) {
    const ps = await executePs(ctx, invocation)
    return {
      kind: 'error',
      text: `Usage: /stop <job-id | subagent-name | all>\n\n${ps.text}`,
    }
  }

  const sessionId = invocation.agent.session.id
  const jobsService = getJobsRegistry(ctx)
  const subagents = ctx.get('subagents')

  if (target.toLowerCase() === 'all') {
    const stopped: string[] = []
    if (jobsService !== undefined) {
      for (const job of jobsService.list(sessionId)) {
        if (job.status === 'running' || job.status === 'stopping') {
          const outcome = jobsService.kill(job.id, sessionId, 'Stopped by /stop all')
          if (outcome === 'requested') stopped.push(`job \`${job.id}\``)
        }
      }
    }
    if (subagents !== undefined) {
      const root = subagents.rootOf(invocation.agent)
      const descendants = await subagents.listDescendants(root.id, invocation.signal)
      for (const entry of descendants) {
        if (ctx.agents.get(entry.id) !== undefined) {
          subagents.interrupt(entry.id, { kind: 'user' })
          stopped.push(`subagent \`${entry.path ?? entry.id}\``)
        }
      }
    }
    if (stopped.length === 0) {
      return { kind: 'success', text: 'No running shell jobs or live subagents to stop.' }
    }
    return { kind: 'success', text: `Stop requested for: ${stopped.join(', ')}.` }
  }

  if (jobsService !== undefined) {
    const matchingJob = jobsService.list(sessionId).find(job => job.id === target)
    if (matchingJob !== undefined) {
      const outcome = jobsService.kill(matchingJob.id, sessionId, 'Stopped by /stop')
      return outcome === 'requested'
        ? { kind: 'success', text: `Stop requested for job \`${matchingJob.id}\` (${matchingJob.label}).` }
        : { kind: 'success', text: `Job \`${matchingJob.id}\` had already finished (${matchingJob.status}).` }
    }
  }

  if (subagents !== undefined) {
    try {
      const resolvedId = await subagents.resolveName(invocation.agent, target, invocation.signal)
      const root = subagents.rootOf(invocation.agent)
      const descendants = await subagents.listDescendants(root.id, invocation.signal)
      const matched = descendants.find(entry => entry.id === resolvedId || entry.path === target)
      if (matched !== undefined) {
        subagents.interrupt(matched.id, { kind: 'user' })
        return { kind: 'success', text: `Interrupt requested for subagent \`${matched.path ?? matched.id}\`.` }
      }
    } catch (error: unknown) {
      return { kind: 'error', text: `Could not stop "${target}": ${error instanceof Error ? error.message : String(error)}` }
    }
  }

  return { kind: 'error', text: `No matching job or subagent found for "${target}". Run /ps to list active entries.` }
}

async function executeAddDir(ctx: Context, invocation: CommandInvocation): Promise<CommandResult> {
  const registry = ctx.get('workspaceRegistry')
  if (registry === undefined) {
    return { kind: 'error', text: 'Workspace registry is not mounted in this session.' }
  }
  const sessionId = invocation.agent.session.id
  const workspace = registry.resolveBySession(sessionId)
  if (workspace === undefined) {
    return { kind: 'error', text: 'Current session is not attached to a workspace.' }
  }
  const env = registry.environments.require(workspace.defaultEnvironmentId)
  const rawArg = invocation.rawInput.trim().replace(/^["']|["']$/gu, '')

  if (rawArg.length === 0) {
    const dirs = env.resources.map((resource, idx) => `${String(idx + 1)}. \`${resource.path}\`${idx === 0 ? ' _(main)_' : ''}`)
    return {
      kind: 'success',
      text: `Workspace **${workspace.title}** directories:\n${dirs.join('\n')}\n\nUse \`/add-dir <path>\` to append another directory.`,
    }
  }

  const workingDirectory = ctx.get('workingDirectory')
  const baseDir = workingDirectory
    ? await workingDirectory.ensure(invocation.agent, invocation.signal)
    : env.resources[0].path
  const resolved = path.isAbsolute(rawArg) ? path.normalize(rawArg) : path.resolve(baseDir, rawArg)

  try {
    const info = await stat(resolved)
    if (!info.isDirectory()) {
      return { kind: 'error', text: `Not a directory: \`${resolved}\`` }
    }
  } catch (error: unknown) {
    return { kind: 'error', text: `Directory does not exist: \`${resolved}\` (${error instanceof Error ? error.message : String(error)})` }
  }

  if (env.resources.some(resource => resource.path.toLowerCase() === resolved.toLowerCase())) {
    return { kind: 'success', text: `Directory is already in workspace **${workspace.title}**: \`${resolved}\`` }
  }

  try {
    const updated = await registry.environments.setResources(env.id, [
      ...env.resources,
      { kind: 'dir', path: resolved },
    ])
    const dirs = updated.resources.map((resource, idx) => `${String(idx + 1)}. \`${resource.path}\`${idx === 0 ? ' _(main)_' : ''}`)
    return {
      kind: 'success',
      text: `Added \`${resolved}\` to workspace **${workspace.title}**.\n\nWorkspace directories:\n${dirs.join('\n')}`,
    }
  } catch (error: unknown) {
    return { kind: 'error', text: `Failed to add directory: ${error instanceof Error ? error.message : String(error)}` }
  }
}

function artifactDirFor(sessionId: SessionId): string {
  return path.join(resolveDshHomeDir(), 'artifacts', safeSegment(sessionId))
}

async function loadArtifacts(sessionId: SessionId): Promise<StoredArtifact[]> {
  const dir = artifactDirFor(sessionId)
  let entries: string[]
  try {
    entries = await readdir(dir)
  } catch {
    return []
  }
  const items: StoredArtifact[] = []
  for (const name of entries) {
    if (!name.endsWith('.json')) continue
    try {
      const raw = await readFile(path.join(dir, name), 'utf8')
      const parsed: Partial<StoredArtifact> = JSON.parse(raw)
      if (
        typeof parsed.id === 'string'
        && typeof parsed.title === 'string'
        && typeof parsed.markdown === 'string'
        && typeof parsed.createdAt === 'string'
      ) {
        const kind = parsed.kind === 'plan' || parsed.kind === 'diff' || parsed.kind === 'report' ? parsed.kind : 'note'
        items.push({ id: parsed.id, title: parsed.title, kind, createdAt: parsed.createdAt, markdown: parsed.markdown })
      }
    } catch {
      // Skip unreadable or malformed artifact JSON files.
    }
  }
  items.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  return items
}

function detectArtifactKind(markdown: string, title: string): StoredArtifact['kind'] {
  const lower = `${title}\n${markdown.slice(0, 400)}`.toLowerCase()
  if (lower.includes('```diff') || lower.includes('diff --git') || lower.includes('diff')) return 'diff'
  if (lower.includes('plan') || lower.includes('implementation')) return 'plan'
  if (lower.includes('report') || lower.includes('summary') || lower.includes('recap')) return 'report'
  return 'note'
}

function findArtifact(artifacts: readonly StoredArtifact[], query: string): StoredArtifact | undefined {
  const normalized = query.trim().toLowerCase()
  const numeric = normalized.replace(/^#/u, '')
  return artifacts.find(item => item.id.toLowerCase() === normalized || item.id.toLowerCase() === `art-${numeric}`)
    ?? artifacts.find(item => item.title.toLowerCase() === normalized)
    ?? artifacts.find(item => item.title.toLowerCase().includes(normalized))
}

function formatArtifactViewerResult(artifact: StoredArtifact): CommandResult {
  return {
    kind: 'success',
    text: `Opened artifact **${artifact.title}** (\`${artifact.id}\`) in viewer.\n\n---\n\n${artifact.markdown}`,
  }
}

async function executeArtifact(ctx: Context, invocation: CommandInvocation): Promise<CommandResult> {
  const sessionId = invocation.agent.session.id
  const raw = invocation.rawInput.trim()
  const artifacts = await loadArtifacts(sessionId)

  if (raw.length === 0 || raw.toLowerCase() === 'list') {
    if (artifacts.length === 0) {
      return {
        kind: 'success',
        text: 'No artifacts saved in this session yet.\n\nUse `/artifact save [title]` to save the latest assistant plan/diff/report, or `/artifact view <id>` to open one in the split-pane viewer.',
      }
    }
    const rows = artifacts.map(item => `- \`${item.id}\` **[${item.kind}]** ${item.title} _(${item.createdAt.slice(0, 16).replace('T', ' ')})_`)
    return {
      kind: 'success',
      text: `### Session artifacts (${String(artifacts.length)})\n${rows.join('\n')}\n\nRun \`/artifact view <id>\` to open in the split-pane viewer, \`/artifact save [title]\` to save the latest response, or \`/artifact delete <id>\` to remove one.`,
    }
  }

  const [firstToken, ...restTokens] = raw.split(/\s+/u)
  const sub = firstToken?.toLowerCase() ?? ''
  const rest = restTokens.join(' ').trim()

  if (sub === 'save') {
    const events = await readSessionEvents(ctx, sessionId)
    let latestAssistantText = ''
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const event = events[i]
      if (event?.type === 'assistant/message') {
        const text = extractText(event.data.message.content)
        if (text.length > 0) {
          latestAssistantText = text
          break
        }
      }
    }
    if (latestAssistantText.length === 0) {
      return { kind: 'error', text: 'No assistant message found to save as an artifact.' }
    }
    const nextNum = artifacts.reduce((max, item) => {
      const match = /^art-(\d+)$/u.exec(item.id)
      const value = match ? Number(match[1]) : 0
      return Number.isFinite(value) ? Math.max(max, value) : max
    }, 0) + 1
    const id = `art-${String(nextNum)}`
    const firstHeading = /^#+\s+(.+)$/mu.exec(latestAssistantText)?.[1]?.trim()
    const title = rest.length > 0 ? rest : (firstHeading ?? `Artifact ${String(nextNum)}`)
    const artifact: StoredArtifact = {
      id,
      title,
      kind: detectArtifactKind(latestAssistantText, title),
      createdAt: new Date().toISOString(),
      markdown: latestAssistantText,
    }
    const dir = artifactDirFor(sessionId)
    await mkdir(dir, { recursive: true })
    await writeFile(path.join(dir, `${id}.json`), `${JSON.stringify(artifact, null, 2)}\n`, 'utf8')
    return formatArtifactViewerResult(artifact)
  }

  if (sub === 'delete' || sub === 'rm') {
    if (rest.length === 0) return { kind: 'error', text: 'Usage: /artifact delete <id | title>' }
    const found = findArtifact(artifacts, rest)
    if (found === undefined) return { kind: 'error', text: `Artifact not found: "${rest}"` }
    await unlink(path.join(artifactDirFor(sessionId), `${found.id}.json`))
    return { kind: 'success', text: `Deleted artifact **${found.title}** (\`${found.id}\`).` }
  }

  const query = sub === 'view' || sub === 'open' ? rest : raw
  if (query.length === 0) return { kind: 'error', text: 'Usage: /artifact view <id | title>' }
  const found = findArtifact(artifacts, query)
  if (found === undefined) {
    return { kind: 'error', text: `Artifact not found: "${query}". Run \`/artifact list\` to see saved artifacts.` }
  }
  return formatArtifactViewerResult(found)
}

async function readGitStatusFiles(cwd: string): Promise<string[]> {
  try {
    const { stdout } = await execFileAsync('git', ['status', '--short'], {
      cwd,
      timeout: 2500,
      windowsHide: true,
    })
    return stdout
      .split(/\r?\n/u)
      .map(line => line.trimEnd())
      .filter(line => line.length > 0)
      .slice(0, 40)
  } catch {
    return []
  }
}

async function executeRecap(ctx: Context, invocation: CommandInvocation): Promise<CommandResult> {
  const raw = invocation.rawInput.trim()
  let maxMessages = 16
  if (raw.length > 0) {
    if (!/^[1-9]\d*$/u.test(raw)) {
      return { kind: 'error', text: 'Usage: /recap [recent-message-count] (default: 16)' }
    }
    maxMessages = Math.min(40, Number(raw))
  }

  const sessionId = invocation.agent.session.id
  const events = await readSessionEvents(ctx, sessionId)
  const recentLines: string[] = []
  const touchedFiles = new Set<string>()

  for (const event of events) {
    if (event.type === 'user/message' && event.surfaceOp === 'append') {
      const text = extractText(event.data.content)
      if (text.length > 0) recentLines.push(`USER: ${text.slice(0, 600)}`)
    } else if (event.type === 'assistant/message') {
      const text = extractText(event.data.message.content)
      if (text.length > 0) recentLines.push(`ASSISTANT: ${text.slice(0, 600)}`)
    } else if (event.type === 'tool/call') {
      try {
        const parsed: unknown = JSON.parse(event.data.arguments)
        if (parsed !== null && typeof parsed === 'object') {
          for (const key of ['path', 'file_path', 'filePath', 'target_file', 'Path']) {
            const val = (parsed as Record<string, unknown>)[key]
            if (typeof val === 'string' && val.length > 0) touchedFiles.add(val)
          }
        }
      } catch {
        // Ignore non-JSON tool argument payloads.
      }
    }
  }

  const slice = recentLines.slice(-maxMessages)
  if (slice.length === 0) {
    return { kind: 'error', text: 'Nothing to recap yet — this session has no conversation turns.' }
  }

  const workingDirectory = ctx.get('workingDirectory')
  const cwd = workingDirectory
    ? await workingDirectory.ensure(invocation.agent, invocation.signal)
    : process.cwd()
  const gitStatus = await readGitStatusFiles(cwd)

  const promptParts = [
    'Recent conversation turns:',
    slice.join('\n\n'),
  ]
  if (touchedFiles.size > 0) {
    promptParts.push('', 'Files referenced in tool calls:', [...touchedFiles].slice(0, 30).map(file => `- ${file}`).join('\n'))
  }
  if (gitStatus.length > 0) {
    promptParts.push('', 'Current `git status --short`:', gitStatus.join('\n'))
  }

  const selected = invocation.agent.model.current() ?? ctx.agentDefaultModel.currentSelection()
  const messages: RequestMessage[] = [
    { role: 'user', content: [{ type: 'text', text: promptParts.join('\n') }] },
  ]

  let card = ''
  try {
    for await (const chunk of ctx.llm.stream({
      provider: selected.provider,
      model: selected.model,
      ...(selected.reasoningEffort === undefined ? {} : { reasoningEffort: selected.reasoningEffort }),
      system: RECAP_SYSTEM_PROMPT,
      messages,
      maxTokens: 1024,
      signal: invocation.signal,
    })) {
      if (chunk.type === 'text-delta') card += chunk.text
    }
  } catch (error: unknown) {
    if (invocation.signal.aborted) return { kind: 'error', text: 'Recap cancelled.' }
    return { kind: 'error', text: `Recap failed: ${error instanceof Error ? error.message : String(error)}` }
  }

  const trimmed = card.trim()
  return {
    kind: 'success',
    text: trimmed.length > 0 ? `## Where we left off\n\n${trimmed}` : '(No recap generated.)',
  }
}

async function listVisibleSkills(ctx: Context, invocation: CommandInvocation): Promise<readonly SkillSummary[] | undefined> {
  const presets = ctx.get('agentPresets')
  const scoped = presets?.serviceFor(invocation.agent, 'skills')
  const skillRegistry = scoped ?? ctx.get('skills')
  if (skillRegistry === undefined) return undefined
  const workingDirectory = ctx.get('workingDirectory')
  const cwd = workingDirectory
    ? await workingDirectory.ensure(invocation.agent, invocation.signal)
    : undefined
  return skillRegistry.list({ cwd, scope: invocation.agent, signal: invocation.signal })
}

async function executeSkills(ctx: Context, invocation: CommandInvocation): Promise<CommandResult> {
  const skills = await listVisibleSkills(ctx, invocation)
  if (skills === undefined) {
    return { kind: 'error', text: 'Skill registry is not mounted in this session.' }
  }
  const query = invocation.rawInput.trim().toLowerCase()
  const filtered = query.length === 0
    ? skills
    : skills.filter(skill =>
      skill.name.toLowerCase().includes(query)
      || skill.description.toLowerCase().includes(query)
      || skill.source.toLowerCase().includes(query),
    )

  if (filtered.length === 0) {
    return {
      kind: 'success',
      text: query.length === 0
        ? 'No skills discovered yet. Use `/learn <skill-name> <instructions>` to create one.'
        : `No skills matched "${invocation.rawInput.trim()}".`,
    }
  }

  const rows = filtered.map((skill) => {
    const location = skill.path ? ` — \`${skill.path}\`` : ''
    return `- **\`${skill.name}\`** _(${skill.source})_: ${skill.description}${location}`
  })
  return {
    kind: 'success',
    text: `### Skills (${String(filtered.length)})\n${rows.join('\n')}\n\nUse \`/learn <name> <description>\` to create a new skill.`,
  }
}

function toKebabSkillName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
}

async function executeLearn(ctx: Context, invocation: CommandInvocation): Promise<CommandResult> {
  const raw = invocation.rawInput.trim()
  if (raw.length === 0) {
    return { kind: 'error', text: 'Usage: /learn <skill-name> [description or instructions]' }
  }

  const firstSpace = raw.search(/\s/u)
  const rawName = firstSpace === -1 ? raw : raw.slice(0, firstSpace)
  const instructions = firstSpace === -1 ? '' : raw.slice(firstSpace + 1).trim()
  const skillName = toKebabSkillName(rawName)

  if (!isSkillName(skillName)) {
    return { kind: 'error', text: `Invalid skill name "${rawName}". Use lowercase letters, digits, and hyphens (e.g. \`deploy-checks\`).` }
  }

  const events = await readSessionEvents(ctx, invocation.agent.session.id)
  const recentContext: string[] = []
  for (const event of events) {
    if (event.type === 'user/message' && event.surfaceOp === 'append') {
      const text = extractText(event.data.content)
      if (text.length > 0) recentContext.push(`USER: ${text.slice(0, 500)}`)
    } else if (event.type === 'assistant/message') {
      const text = extractText(event.data.message.content)
      if (text.length > 0) recentContext.push(`ASSISTANT: ${text.slice(0, 500)}`)
    }
  }

  const selected = invocation.agent.model.current() ?? ctx.agentDefaultModel.currentSelection()
  const draftPrompt = [
    `Create a SKILL.md for skill name: \`${skillName}\`.`,
    instructions.length > 0
      ? `User instructions / topic: ${instructions}`
      : 'Derive the skill procedure and best practices from the recent conversation below.',
    recentContext.length > 0 ? `\nRecent conversation context:\n${recentContext.slice(-12).join('\n\n')}` : '',
  ].join('\n')

  let body = ''
  try {
    for await (const chunk of ctx.llm.stream({
      provider: selected.provider,
      model: selected.model,
      ...(selected.reasoningEffort === undefined ? {} : { reasoningEffort: selected.reasoningEffort }),
      system: LEARN_SYSTEM_PROMPT,
      messages: [{ role: 'user', content: [{ type: 'text', text: draftPrompt }] }],
      maxTokens: 1536,
      signal: invocation.signal,
    })) {
      if (chunk.type === 'text-delta') body += chunk.text
    }
  } catch (error: unknown) {
    if (invocation.signal.aborted) return { kind: 'error', text: 'Skill creation cancelled.' }
    return { kind: 'error', text: `Failed to draft skill: ${error instanceof Error ? error.message : String(error)}` }
  }

  let skillMarkdown = body.trim().replace(/^```(?:markdown|md)?\r?\n/iu, '').replace(/\r?\n```$/u, '').trim()
  if (!skillMarkdown.startsWith('---')) {
    const desc = instructions.length > 0 ? instructions.slice(0, 140) : `Reusable workflow for ${skillName}`
    skillMarkdown = `---\nname: ${skillName}\ndescription: ${JSON.stringify(desc)}\n---\n\n${skillMarkdown}`
  }

  const skillDir = path.join(resolveDshHomeDir(), 'skills', skillName)
  const skillFile = path.join(skillDir, 'SKILL.md')
  await mkdir(skillDir, { recursive: true })
  await writeFile(skillFile, `${skillMarkdown}\n`, 'utf8')

  return {
    kind: 'success',
    text: `Created skill **\`${skillName}\`** at \`${skillFile}\`.\nRun \`/skills\` to view all available skills.\n\n\`\`\`markdown\n${skillMarkdown}\n\`\`\``,
  }
}

/**
 * Register `/ps`, `/stop`, `/add-dir`, `/artifact`, `/recap`, `/learn`, and `/skills`.
 * @param ctx - SessionController context.
 */
export function registerExtendedCommands(ctx: Context): void {
  ctx.inject(['commands'], (cmdCtx) => {
    cmdCtx.effect(() => cmdCtx.commands.register({
      definitionId: brandString<CommandDefinitionId>('@deepseek-ai/dsh-command-ps'),
      name: 'ps',
      description: 'List spawned shell jobs and subagents in this session',
      handler: invocation => executePs(ctx, invocation),
    }), 'session-controller: /ps command')

    cmdCtx.effect(() => cmdCtx.commands.register({
      definitionId: brandString<CommandDefinitionId>('@deepseek-ai/dsh-command-stop'),
      name: 'stop',
      description: 'Stop a running shell job or subagent (or all)',
      input: { hint: '<id | name | all>' },
      handler: invocation => executeStop(ctx, invocation),
    }), 'session-controller: /stop command')

    cmdCtx.effect(() => cmdCtx.commands.register({
      definitionId: brandString<CommandDefinitionId>('@deepseek-ai/dsh-command-add-dir'),
      name: 'add-dir',
      description: 'Append a directory to the current workspace environment',
      input: { hint: '[path]' },
      handler: invocation => executeAddDir(ctx, invocation),
    }), 'session-controller: /add-dir command')

    cmdCtx.effect(() => cmdCtx.commands.register({
      definitionId: brandString<CommandDefinitionId>('@deepseek-ai/dsh-command-artifact'),
      name: 'artifact',
      description: 'Store plans/diffs/reports and open them in the split-pane viewer',
      input: { hint: '[list | save [title] | view <id> | delete <id>]' },
      handler: invocation => executeArtifact(ctx, invocation),
    }), 'session-controller: /artifact command')

    cmdCtx.effect(() => cmdCtx.commands.register({
      definitionId: brandString<CommandDefinitionId>('@deepseek-ai/dsh-command-recap'),
      name: 'recap',
      description: 'Summarize recent turns and modified files into a quick recap card',
      input: { hint: '[turns]' },
      handler: invocation => executeRecap(ctx, invocation),
    }), 'session-controller: /recap command')

    cmdCtx.effect(() => cmdCtx.commands.register({
      definitionId: brandString<CommandDefinitionId>('@deepseek-ai/dsh-command-learn'),
      name: 'learn',
      description: 'Create a reusable SKILL.md skill from instructions or recent context',
      input: { hint: '<skill-name> [instructions]' },
      handler: invocation => executeLearn(ctx, invocation),
    }), 'session-controller: /learn command')

    cmdCtx.effect(() => cmdCtx.commands.register({
      definitionId: brandString<CommandDefinitionId>('@deepseek-ai/dsh-command-skills'),
      name: 'skills',
      description: 'List discovered skills available in this session',
      input: { hint: '[filter]' },
      handler: invocation => executeSkills(ctx, invocation),
    }), 'session-controller: /skills command')
  })
}
