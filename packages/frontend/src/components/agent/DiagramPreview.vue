<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted, watch } from 'vue'
import { useMutationObserver } from '@vueuse/core'
import library from 'mermaid/dist/mermaid.min.js?raw'
// The frame has its own opaque origin. Only our local renderer can run.
// Untrusted diagram text never becomes part of the frame document or a script.
const props = defineProps<{ code: string; large?: boolean }>()
const el = ref<HTMLIFrameElement>()
const height = ref(200)
const zoom = ref(1)
function scale(by: number) {
  zoom.value = by === 0 ? 1 : Math.max(0.25, Math.min(8, zoom.value * by))
  el.value?.contentWindow?.postMessage({ zoom: zoom.value, seq }, '*')
}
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
let latest=0, applyZoom, drag
document.addEventListener('pointerdown', e=>{
 if(e.button !== 0) return
 drag=[e.clientX+scrollX,e.clientY+scrollY]
 document.body.setPointerCapture(e.pointerId)
})
document.addEventListener('pointermove', e=>{if(drag)scrollTo(drag[0]-e.clientX,drag[1]-e.clientY)})
document.addEventListener('lostpointercapture',()=>drag=null)
window.addEventListener('message',async event=>{
 if(event.source!==parent)return
 const {code,dark,seq,zoom}=event.data
 if(zoom){ if(seq===latest)applyZoom?.(zoom); return }
 document.documentElement.style.backgroundColor=dark?'#19191c':'#ffffff'
 latest=seq
 try{
  mermaid.initialize({startOnLoad:false,securityLevel:'strict',theme:'base',themeVariables:dark?{darkMode:true,background:'#19191c',primaryColor:'#382337',primaryBorderColor:'#e6558e',primaryTextColor:'#f6f1f5',lineColor:'#bdadbc',secondaryColor:'#29263c',tertiaryColor:'#272329'}:{primaryColor:'#fff1f6',primaryBorderColor:'#dd467c',primaryTextColor:'#392832',lineColor:'#725b6c'},htmlLabels:false,flowchart:{htmlLabels:false},maxTextSize:30000,maxEdges:350,suppressErrorRendering:true})
  const result=await mermaid.render('diagram'+seq,code)
  if(seq!==latest)return
  document.body.innerHTML=result.svg
  document.querySelectorAll('a').forEach(a=>a.replaceWith(...a.childNodes))
  const svg=document.querySelector('svg')
  const max=svg.getBoundingClientRect().width
  let factor=1
  svg.style.maxWidth='none'
  svg.style.height='auto'
  const resize=()=>{
   const base=Math.min(max||Infinity, Math.max(1,document.documentElement.clientWidth-16))
   svg.style.width=(base*factor)+'px'
   svg.style.cursor=factor>1?'grab':'auto'
   parent.postMessage({seq,height:svg.getBoundingClientRect().height/factor+18},'*')
  }
  applyZoom=z=>{
   const ratio=z/factor,x=(scrollX+innerWidth/2)*ratio-innerWidth/2,y=(scrollY+innerHeight/2)*ratio-innerHeight/2
   factor=z
   resize()
   scrollTo(z===1?0:x,z===1?0:y)
  }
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
    zoom.value = 1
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
  <div v-if="!blocked && !error" class="flex items-center justify-end gap-3 p-1 text-xs">
    <button aria-label="Zoom out" class="ti ti-zoom-out p-1" @click="scale(0.8)" />
    <button title="Reset zoom" class="mono" @click="scale(0)">{{ Math.round(100 * zoom) }}%</button>
    <button aria-label="Zoom in" class="ti ti-zoom-in p-1" @click="scale(1.25)" />
  </div>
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
