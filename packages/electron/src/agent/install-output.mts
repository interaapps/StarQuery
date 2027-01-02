import { homedir } from 'node:os'
import type { Readable } from 'node:stream'
import { stripVTControlCharacters } from 'node:util'

const maxLength = 16 * 1024
const maxLine = 2048

// Only installer stdout/stderr reach this buffer. Handle both line-oriented
// output and carriage-return progress bars without loading a terminal emulator.
export function installOutput(publish: (text: string) => void) {
  let text = ''
  let timer: ReturnType<typeof setTimeout> | undefined
  const home = homedir()

  function flush() {
    clearTimeout(timer)
    timer = undefined
    publish(text)
  }

  function append(line: string) {
    if (!line) return
    text += line + '\n'
    if (text.length > maxLength) text = text.slice(text.indexOf('\n', text.length - maxLength) + 1)
    timer ??= setTimeout(flush, 80)
  }

  function watch(stream: Readable) {
    // Sanitize complete lines, even when an escape sequence or secret spans chunks.
    let pending = ''
    let oversized = false
    function line() {
      const value = stripVTControlCharacters(pending)
        .replace(/[\p{Cc}\p{Cf}]/gu, '')
        .trimEnd()
      if (oversized) append('[Long line omitted]')
      else if (
        /authorization|bearer\s|api[ _-]?key|password|secret|token|oauth|device[ _-]?code|\bsk-[\w-]{10,}/i.test(
          value,
        )
      )
        append('[Sensitive output hidden]')
      else append(value.replace(/https?:\/\/\S+/gi, '[URL]').replaceAll(home, '~'))
      pending = ''
      oversized = false
    }

    stream.setEncoding('utf8')
    stream.on('data', (data: string) => {
      const parts = data.split(/[\r\n]/)
      for (let i = 0; i < parts.length; i++) {
        if (i) line()
        if (pending.length + parts[i].length > maxLine) oversized = true
        if (!oversized) pending += parts[i]
      }
    })
    stream.once('end', line)
    stream.once('error', () => append('[Installer output interrupted]'))
  }

  return { append, watch, flush }
}
