import { shallowReactive } from 'vue'
import type { JoinSource } from './views'
// Each mounted grid supplies its current result on demand. No cache survives tab closure.
export const openResults = shallowReactive(new Map<string, () => JoinSource>())
