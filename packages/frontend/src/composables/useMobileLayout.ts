import { createSharedComposable, useMediaQuery } from '@vueuse/core'
import { computed, ref, watch } from 'vue'
import { isElectronDesktop } from '@/services/desktop-config'
import { useTabsStore } from '@/stores/tabs-store'

export const useMobileLayout = createSharedComposable(() => {
  const narrow = useMediaQuery('(max-width: 959px)')
  const mobile = computed(() => !isElectronDesktop() && narrow.value)
  const tabs = useTabsStore()
  const browsing = ref(false)
  const explorer = computed(() => mobile.value && (browsing.value || !tabs.tabs.length))

  watch(mobile, () => (browsing.value = false))
  // Opening an already selected resource can leave both the tab ID and index unchanged.
  tabs.$onAction(({ name }) => {
    if (name === 'openNewTab' || name === 'focusPane' || name === 'restore') {
      browsing.value = false
    }
  })

  return { mobile, explorer, browsing }
})
