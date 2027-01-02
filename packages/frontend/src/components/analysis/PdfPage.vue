<script setup lang="ts">
import { ref, watch, onBeforeUnmount, onMounted } from 'vue'
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
GlobalWorkerOptions.workerSrc = worker
const props = defineProps<{ bytes: Uint8Array }>()
const canvas = ref<HTMLCanvasElement>()
const page = ref(1),
  pages = ref(0),
  error = ref(false)
const task = getDocument({
  data: props.bytes.slice(),
  useSystemFonts: true,
  enableXfa: false,
  maxImageSize: 16_000_000,
})
let doc: PDFDocumentProxy | undefined
let rendering: ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']> | undefined
async function render() {
  const index = page.value
  rendering?.cancel()
  try {
    const pdfPage = await doc!.getPage(index)
    if (!canvas.value || index !== page.value) return
    const base = pdfPage.getViewport({ scale: 1 })
    const viewport = pdfPage.getViewport({ scale: Math.min(800 / base.width, 1400 / base.height) })
    canvas.value.width = viewport.width
    canvas.value.height = viewport.height
    rendering = pdfPage.render({ canvas: canvas.value, viewport })
    await rendering.promise
  } catch (e) {
    if ((e as Error).name !== 'RenderingCancelledException') error.value = true
  }
}
onMounted(async () => {
  try {
    doc = await task.promise
    pages.value = doc.numPages
    await render()
  } catch {
    error.value = true
  }
})
watch(page, render)
onBeforeUnmount(() => {
  rendering?.cancel()
  void task.destroy()
})
</script>
<template>
  <div v-if="error">Unable to preview this PDF.</div>
  <div v-else>
    <div class="flex justify-center gap-4 py-2">
      <button aria-label="Previous page" :disabled="page <= 1" @click="page--">←</button>
      {{ page }} / {{ pages || '…' }}
      <button aria-label="Next page" :disabled="page >= pages" @click="page++">→</button>
    </div>
    <canvas ref="canvas" class="max-w-full" />
  </div>
</template>
