import { defineStore } from 'pinia'
import { onScopeDispose, ref, shallowRef } from 'vue'
import type { DesktopUpdate } from '../../../types/updates.mts'

export const useDesktopUpdates = defineStore('desktopUpdates', () => {
  const bridge = window.starqueryDesktop!.updates!
  const state = shallowRef<DesktopUpdate>()
  const dismissed = ref('')
  const error = ref('')
  const wait = ref(false)

  onScopeDispose(
    bridge.subscribe((value) => {
      state.value = value
    }),
  )
  void bridge
    .get()
    .then((value) => {
      state.value ??= value
    })
    .catch(() => {
      error.value = 'Could not load desktop update settings.'
    })
  async function invoke(action: () => Promise<void>) {
    if (wait.value) return
    wait.value = true
    error.value = ''
    try {
      await action()
    } catch {
      error.value = 'Could not complete the update action. Please try again.'
    } finally {
      wait.value = false
    }
  }
  return { state, dismissed, error, wait, invoke }
})
