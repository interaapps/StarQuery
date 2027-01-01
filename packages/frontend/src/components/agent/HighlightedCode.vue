<script setup lang="ts">
import { computed } from 'vue'
import { useDebounce } from '@vueuse/core'
import { highlight } from '@/services/syntax-highlight'

const props = defineProps<{ code: string; lang: string; inline?: boolean }>()
const codeText = computed(() => props.code)
const settled = props.inline ? codeText : useDebounce(codeText, 90)
const html = computed(() => {
  if (settled.value !== props.code) return
  const markup = highlight(props.code, props.lang)
  return props.inline ? markup?.replace(/\r?\n/g, ' ↵ ') : markup
})
</script>
<template>
  <span v-if="inline" class="syntax-code mono whitespace-nowrap"
    ><span v-if="html" v-html="html" /><template v-else>{{ code }}</template></span
  >
  <pre
    v-else
    class="syntax-code mono select-text p-3 text-xs leading-relaxed max-h-[50vh] overflow-auto"
  ><code v-if="html" v-html="html"/><code v-else>{{code}}</code></pre>
</template>
<style scoped>
pre.syntax-code {
  background: rgb(120 120 130/0.035);
  tab-size: 2;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.syntax-code {
  --keyword: #963bb4;
  --string: #0b7657;
  --number: #a14d14;
  --function: #2d5abc;
}
:global(.dark .syntax-code) {
  --keyword: #dd97fc;
  --string: #82d8b2;
  --number: #f7b976;
  --function: #85baff;
}
.syntax-code :deep(:is(.hljs-keyword, .hljs-type, .hljs-selector-tag, .hljs-tag, .hljs-meta)) {
  color: var(--keyword);
}
.syntax-code :deep(:is(.hljs-string, .hljs-code, .hljs-addition, .hljs-regexp)) {
  color: var(--string);
}
.syntax-code :deep(:is(.hljs-number, .hljs-literal, .hljs-variable, .hljs-deletion)) {
  color: var(--number);
}
.syntax-code
  :deep(
    :is(
      .hljs-title,
      .hljs-built_in,
      .hljs-name,
      .hljs-property,
      .hljs-attr,
      .hljs-section,
      .hljs-link,
      .hljs-symbol
    )
  ) {
  color: var(--function);
}
.syntax-code :deep(.hljs-comment) {
  opacity: 0.6;
  font-style: italic;
}
.syntax-code :deep(:is(.hljs-section, .hljs-strong)) {
  font-weight: 650;
}
.syntax-code :deep(.hljs-emphasis) {
  font-style: italic;
  color: var(--keyword);
}
.syntax-code :deep(.hljs-bullet) {
  color: var(--number);
}
</style>
