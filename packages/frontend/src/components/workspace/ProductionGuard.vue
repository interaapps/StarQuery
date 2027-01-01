<script setup lang="ts">
import { onBeforeUnmount } from 'vue'
import Dialog from 'primevue/dialog'
import Button from 'primevue/button'
import { pendingGuard, finishGuard } from '@/services/production'
onBeforeUnmount(() => finishGuard(false))
</script>
<template>
  <Dialog
    modal
    :visible="!!pendingGuard"
    header="Confirm production operation"
    class="w-[32rem] max-w-[94vw]"
    @update:visible="finishGuard(false)"
  >
    <template v-if="pendingGuard">
      <div class="flex items-center gap-2 text-red-600 dark:text-red-400 text-sm font-semibold">
        <i class="ti ti-shield-exclamation" />{{ pendingGuard.source }}
      </div>
      <p class="text-sm mt-3">{{ pendingGuard.action }}</p>
      <pre
        v-if="pendingGuard.preview"
        class="mono whitespace-pre-wrap break-all mt-3 border app-border rounded-md p-3 text-xs max-h-60 overflow-auto"
        >{{ pendingGuard.preview }}</pre
      >
    </template>
    <template #footer>
      <Button autofocus text severity="secondary" label="Cancel" @click="finishGuard(false)" />
      <Button severity="danger" label="Continue on production" @click="finishGuard(true)" />
    </template>
  </Dialog>
</template>
