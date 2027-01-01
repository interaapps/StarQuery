<script setup lang="ts">
import { computed } from 'vue'
import DOMPurify from 'dompurify'
const props = defineProps<{ code: string; large?: boolean }>()
// Parse in an inert template, then render the sanitized fragment in a
// scriptless, origin-isolated document. The parent never mounts model HTML.
const documentText = computed(() => {
  const template = document.createElement('template')
  template.innerHTML = props.code
  const root = template.content.ownerDocument.createElement('div')
  root.append(template.content)
  DOMPurify.sanitize(root, {
    IN_PLACE: true,
    USE_PROFILES: { html: true, svg: true, svgFilters: true },
    FORBID_TAGS: [
      'a',
      'area',
      'base',
      'meta',
      'link',
      'form',
      'input',
      'button',
      'textarea',
      'select',
      'iframe',
      'video',
      'audio',
      'object',
      'embed',
      'foreignobject',
      'animate',
      'set',
      'animatetransform',
      'animatemotion',
      'use',
    ],
    FORBID_ATTR: [
      'src',
      'srcset',
      'href',
      'xlink:href',
      'action',
      'formaction',
      'autofocus',
      'tabindex',
      'contenteditable',
      'target',
      'ping',
      'poster',
    ],
  })
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><style>body{margin:14px;font:14px system-ui;background:white;color:#1c1c22;overflow-wrap:anywhere}svg{max-width:100%}</style><body>${root.innerHTML}</body>`
})
</script>
<template>
  <iframe
    sandbox=""
    title="Static preview"
    referrerpolicy="no-referrer"
    class="block border-0 w-full bg-white"
    :class="large ? 'h-[72vh]' : 'h-64'"
    :srcdoc="documentText"
  />
</template>
