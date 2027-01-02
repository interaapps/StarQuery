import type { ComputedRef, InjectionKey } from 'vue'
import type { SQLTableTabData } from '@/types/sql'
import type { Relation } from './relations'
export const relationKey: InjectionKey<
  ComputedRef<{
    links: Relation[]
    related: Relation[]
    keys: string[]
    data: SQLTableTabData
    schema?: string
    canRun: boolean
    filter: (sql: string, append: boolean) => void
    sort: (field: string, append: boolean) => void
  }>
> = Symbol('table relations')
