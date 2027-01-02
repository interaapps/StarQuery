<script setup lang="ts">
import { computed, ref, defineAsyncComponent } from 'vue'
import { binaryType, encode64, hexDump } from '@/services/binary'
import Button from 'primevue/button'
import { useToast } from 'primevue/usetoast'
const PdfPage = defineAsyncComponent(() => import('./PdfPage.vue'))
const props = defineProps<{ bytes: Uint8Array }>()
const toast = useToast()
const mime = computed(() => binaryType(props.bytes))
const base64 = computed(() => encode64(props.bytes))
const mode = ref(mime.value === 'application/octet-stream' ? 'Hex' : 'Preview')
const formats = computed(() => [
  ...(mime.value === 'application/octet-stream' ? [] : ['Preview']),
  'Hex',
  'UTF-8',
  'Base64',
])
const offset = ref(0)
const length = computed(() => (mode.value === 'Base64' ? base64.value.length : props.bytes.length))
const chunk = computed(() => props.bytes.subarray(offset.value, offset.value + 4096))
const text = computed(() =>
  mode.value === 'Hex'
    ? hexDump(chunk.value, offset.value)
    : mode.value === 'Base64'
      ? base64.value.slice(offset.value, offset.value + 4096)
      : new TextDecoder().decode(chunk.value),
)
function chooseFormat(format: string) {
  mode.value = format
  offset.value = 0
}
async function copy() {
  try {
    await navigator.clipboard.writeText(base64.value)
    toast.add({ severity: 'success', summary: 'Base64 copied', life: 1500 })
  } catch {
    toast.add({ severity: 'error', summary: 'Clipboard unavailable', life: 2000 })
  }
}
function download() {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([props.bytes.slice()], { type: mime.value }))
  link.download =
    'cell.' + (mime.value === 'application/octet-stream' ? 'bin' : mime.value.split('/')[1])
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
</script>
<template>
  <section class="text-xs border app-border rounded-md p-2">
    <div class="flex items-center justify-between gap-1">
      <span>{{ bytes.length.toLocaleString() }} bytes · {{ mime }}</span>
      <Button size="small" text label="Copy Base64" @click="copy" />
      <Button
        size="small"
        text
        icon="ti ti-download"
        aria-label="Download bytes"
        @click="download"
      />
    </div>
    <div class="flex gap-3 my-2">
      <button
        v-for="f in formats"
        :key="f"
        :class="mode === f ? 'text-primary-500 font-bold' : 'opacity-70'"
        @click="chooseFormat(f)"
      >
        {{ f }}
      </button>
    </div>
    <div class="max-h-[52vh] overflow-auto">
      <PdfPage v-if="mode === 'Preview' && mime === 'application/pdf'" :bytes="bytes" />
      <img
        v-else-if="mode === 'Preview'"
        :src="'data:' + mime + ';base64,' + base64"
        alt="Binary preview"
      />
      <pre v-else class="mono" :class="mode === 'Hex' ? '' : 'whitespace-pre-wrap break-all'">{{
        text
      }}</pre>
    </div>
    <div v-if="mode !== 'Preview' && length > 4096" class="flex items-center justify-between mt-2">
      <button :disabled="!offset" @click="offset -= 4096">← Previous</button>
      {{ offset + 1 }}–{{ Math.min(length, offset + 4096) }} / {{ length }}
      <button :disabled="offset + 4096 >= length" @click="offset += 4096">Next →</button>
    </div>
  </section>
</template>
