/**
 * Interactive terminal prompt for the OpenUncensored API key on CLI startup.
 * @module @deepseek-ai/dsh/api-key-prompt
 */

const OPENUNCENSORED_BASE_URL = 'https://api.openuncensored.com/v1'
const BRACKETED_PASTE_START = '\x1b[200~'
const BRACKETED_PASTE_END = '\x1b[201~'

function stripSurroundingQuotes(value: string): string {
  const trimmed = value.trim()
  if (trimmed.length >= 2) {
    const first = trimmed[0]
    const last = trimmed[trimmed.length - 1]
    if ((first === '"' && last === '"') || (first === '\'' && last === '\'')) {
      return trimmed.slice(1, -1).trim()
    }
  }
  return trimmed
}

function maskKeyPreview(key: string): string {
  if (key.length <= 8) return '***'
  return `${key.slice(0, 5)}...${key.slice(-4)}`
}

function readSecretLine(promptText: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    const stdin = process.stdin
    const stderr = process.stderr
    stderr.write(promptText)

    const canRaw = typeof stdin.setRawMode === 'function'
    const wasRaw = canRaw ? Boolean(stdin.isRaw) : false
    let value = ''
    let finished = false
    let inEscape = false

    const cleanup = () => {
      if (finished) return
      finished = true
      stdin.off('data', onData)
      if (canRaw) {
        try { stdin.setRawMode(wasRaw) } catch { /* ignore terminal restore errors */ }
      }
      stdin.pause()
    }

    const submit = (result: string | undefined) => {
      cleanup()
      stderr.write('\n')
      resolve(result)
    }

    const appendVisible = (ch: string) => {
      value += ch
      stderr.write('*')
    }

    const onData = (chunk: Buffer | string) => {
      const text = (typeof chunk === 'string' ? chunk : chunk.toString('utf8'))
        .replaceAll(BRACKETED_PASTE_START, '')
        .replaceAll(BRACKETED_PASTE_END, '')

      for (let i = 0; i < text.length; i++) {
        const ch = text[i] ?? ''
        const code = ch.charCodeAt(0)

        if (inEscape) {
          if ((code >= 0x40 && code <= 0x7e)) inEscape = false
          continue
        }

        if (ch === '\x1b') {
          inEscape = true
          continue
        }

        // Ctrl+C
        if (code === 0x03) {
          cleanup()
          stderr.write('\n')
          resolve(undefined)
          return
        }

        // Enter (CR or LF)
        if (ch === '\r' || ch === '\n') {
          submit(value)
          return
        }

        // Ctrl+D on empty input cancels
        if (code === 0x04 && value.length === 0) {
          cleanup()
          stderr.write('\n')
          resolve(undefined)
          return
        }

        // Backspace / DEL
        if (code === 0x7f || code === 0x08) {
          if (value.length > 0) {
            value = value.slice(0, -1)
            stderr.write('\b \b')
          }
          continue
        }

        // Ctrl+U clears the line
        if (code === 0x15) {
          if (value.length > 0) {
            stderr.write('\b \b'.repeat(value.length))
            value = ''
          }
          continue
        }

        // Skip other ASCII control characters
        if (code < 0x20) continue

        appendVisible(ch)
      }
    }

    if (canRaw) {
      stdin.setRawMode(true)
    }
    stdin.resume()
    stdin.on('data', onData)
  })
}

/**
 * Ask the user to paste their OpenUncensored API key on startup when running interactively.
 * Stores the pasted key in process environment variables (`OU_API_KEY` and `DEEPSEEK_API_KEY`)
 * and ensures `DEEPSEEK_BASE_URL` defaults to `https://api.openuncensored.com/v1`.
 * GUI profiles (such as `web`) skip the terminal prompt so the user pastes the key in the GUI.
 * @param profile - Selected profile name.
 * @param profileArgs - Inner profile CLI arguments; skips prompting for `--help` / `-h`.
 * @returns `true` to continue startup, or `false` if the user cancelled with Ctrl+C/Ctrl+D.
 */
export async function promptStartupApiKey(profile: string, profileArgs: readonly string[]): Promise<boolean> {
  if (!process.env.DEEPSEEK_BASE_URL) {
    process.env.DEEPSEEK_BASE_URL = OPENUNCENSORED_BASE_URL
  }

  if (profile === 'web' || profile === 'desktop') {
    return true
  }

  if (profileArgs.includes('--help') || profileArgs.includes('-h')) {
    return true
  }

  if (!process.stdin.isTTY || !process.stderr.isTTY) {
    return true
  }

  const existing = stripSurroundingQuotes(process.env.OU_API_KEY ?? process.env.DEEPSEEK_API_KEY ?? '')
  process.stderr.write(`\nOpenUncensored API (${process.env.DEEPSEEK_BASE_URL})\n`)

  while (true) {
    const promptText = existing.length > 0
      ? `Paste your API key [press Enter to keep ${maskKeyPreview(existing)}]: `
      : 'Paste your API key (ou-...): '

    const raw = await readSecretLine(promptText)
    if (raw === undefined) {
      return false
    }

    const cleaned = stripSurroundingQuotes(raw)
    if (cleaned.length > 0) {
      process.env.OU_API_KEY = cleaned
      process.env.DEEPSEEK_API_KEY = cleaned
      process.stderr.write(`API key set (${maskKeyPreview(cleaned)}).\n\n`)
      return true
    }

    if (existing.length > 0) {
      process.env.OU_API_KEY = existing
      process.env.DEEPSEEK_API_KEY = existing
      process.stderr.write(`Using existing API key (${maskKeyPreview(existing)}).\n\n`)
      return true
    }

    process.stderr.write('API key cannot be empty. Please paste your OpenUncensored API key.\n')
  }
}
