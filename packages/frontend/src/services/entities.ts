import { ref, shallowRef } from 'vue'
import type { SQLTableTabData } from '@/types/sql'
import type { Relation } from '@/datasources/shared-sql/relations'
import type { ColumnSetting } from '@/components/table/column-settings'
import type { Row } from '@/components/analysis/result-data'
export type Entity = {
  data?: SQLTableTabData
  column: string
  row: Row
  keys: string[]
  links: Relation[]
  settings: ColumnSetting[]
  schema?: string
}
export const entity = shallowRef<Entity>()
export const followed = shallowRef<Entity>()
export const exploring = ref(false)
export function explore(value: Entity) {
  entity.value = value
  exploring.value = true
}
export function clearEntities() {
  followed.value = entity.value = undefined
  exploring.value = false
}
