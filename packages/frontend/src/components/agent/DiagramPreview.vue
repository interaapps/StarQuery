<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted, watch } from 'vue'
import { useMutationObserver } from '@vueuse/core'
import library from 'mermaid/dist/mermaid.min.js?raw'
// The frame has its own opaque origin. Only our local renderer can run.
// Untrusted diagram text never becomes part of the frame document or a script.
const props = defineProps<{ code: string; large?: boolean }>()
const el = ref<HTMLIFrameElement>()
const height = ref(200)
const error = ref('')
const dark = ref(document.documentElement.classList.contains('dark'))
useMutationObserver(
  document.documentElement,
  () => (dark.value = document.documentElement.classList.contains('dark')),
  { attributes: true, attributeFilter: ['class'] },
)
const nonce = crypto.randomUUID().replace(/-/g, '')
const html = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<style>body{margin:8px;font:13px system-ui}svg{display:block;margin:auto}a{pointer-events:none}</style>
<script nonce="${nonce}">${library}
<\/script>
<script nonce="${nonce}">
let latest=0
window.addEventListener('message',async event=>{
 if(event.source!==parent)return
 const {code,dark,seq}=event.data
 document.documentElement.style.backgroundColor=dark?'#19191c':'#ffffff'
 latest=seq
 try{
  mermaid.initialize({startOnLoad:false,securityLevel:'strict',theme:'base',themeVariables:dark?{darkMode:true,background:'#19191c',primaryColor:'#382337',primaryBorderColor:'#e6558e',primaryTextColor:'#f6f1f5',lineColor:'#bdadbc',secondaryColor:'#29263c',tertiaryColor:'#272329'}:{primaryColor:'#fff1f6',primaryBorderColor:'#dd467c',primaryTextColor:'#392832',lineColor:'#725b6c'},htmlLabels:false,flowchart:{htmlLabels:false},maxTextSize:30000,maxEdges:350,suppressErrorRendering:true})
  const result=await mermaid.render('diagram'+seq,code)
  if(seq!==latest)return
  document.body.innerHTML=result.svg
  document.querySelectorAll('a').forEach(a=>a.replaceWith(...a.childNodes))
  const svg=document.querySelector('svg')
  const resize=()=>parent.postMessage({seq,height:svg.getBoundingClientRect().height+18},'*')
  resize()
  window.onresize=resize
 }catch{parent.postMessage({seq,error:true},'*')}
})
<\/script>`
const ready = ref(false)
let seq = 0
const blocked = computed(
  () => props.code.length > 30000 || /^\s*---|%%\s*\{|^\s*click\s/im.test(props.code),
)
watch(
  [() => props.code, ready, dark],
  () => {
    if (!ready.value || blocked.value) return
    error.value = ''
    el.value?.contentWindow?.postMessage({ code: props.code, dark: dark.value, seq: ++seq }, '*')
  },
  { flush: 'post' },
)
function receive(e: MessageEvent) {
  if (e.source !== el.value?.contentWindow || e.data?.seq !== seq) return
  if (e.data.error) error.value = 'Could not draw this diagram. Check the Mermaid syntax.'
  if (Number.isFinite(e.data.height))
    height.value = Math.min(props.large ? 1200 : 420, Math.max(65, e.data.height))
}
onMounted(() => window.addEventListener('message', receive))
onUnmounted(() => window.removeEventListener('message', receive))
</script>
<template>
  <p v-if="blocked || error" class="p-3 text-xs opacity-70">
    {{
      error ||
      'Preview supports diagrams up to 30,000 characters without directives or click actions.'
    }}
  </p>
  <iframe
    v-if="!blocked"
    v-show="!error"
    ref="el"
    sandbox="allow-scripts"
    referrerpolicy="no-referrer"
    class="w-full border-0"
    title="Mermaid diagram"
    :style="{ height: height + 'px' }"
    :srcdoc="html"
    @load="ready = true"
  />
</template>
