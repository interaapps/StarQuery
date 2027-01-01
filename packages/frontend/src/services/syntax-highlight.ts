import hljs from 'highlight.js/lib/core'
import sql from 'highlight.js/lib/languages/sql'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import python from 'highlight.js/lib/languages/python'
import bash from 'highlight.js/lib/languages/bash'
import json from 'highlight.js/lib/languages/json'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'
import css from 'highlight.js/lib/languages/css'
import go from 'highlight.js/lib/languages/go'
import java from 'highlight.js/lib/languages/java'
import rust from 'highlight.js/lib/languages/rust'
import diff from 'highlight.js/lib/languages/diff'
import markdown from 'highlight.js/lib/languages/markdown'
for (const [id, grammar] of Object.entries({
  sql,
  javascript,
  typescript,
  python,
  bash,
  json,
  xml,
  yaml,
  css,
  go,
  java,
  rust,
  diff,
  markdown,
})) {
  if (!hljs.getLanguage(id)) hljs.registerLanguage(id, grammar)
}

export function highlight(code: string, language: string) {
  const lang = language === 'shell' ? 'bash' : language
  if (code.length > 80000 || !hljs.getLanguage(lang)) return undefined
  try {
    return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value
  } catch {
    return undefined
  }
}
