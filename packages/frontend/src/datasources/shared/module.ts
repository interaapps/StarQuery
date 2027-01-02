import { markRaw, type Component } from 'vue'
import type { DataSourceDefinition, DataSourceType } from '@/types/datasources'
import type { DataSourceRecord } from '@/types/workspace'

export type DataSourceIssue = { message: string; path?: PropertyKey[] }

export type DataSourceFormInput = {
  name: string
  config: Record<string, unknown>
  redactedSecretFields: string[]
}

export type DataSourceFormContext = {
  definition: DataSourceDefinition
  redactedSecretFields: string[]
  source?: DataSourceRecord | null
}

export type RegisteredDataSourceDefinition = DataSourceDefinition & {
  formComponent: Component
  sidebarResourceExtensionComponent?: Component
  secretFields: readonly string[]
  createDefaultConfig(): Record<string, unknown>
  submissionIssue(input: DataSourceFormInput): DataSourceIssue | undefined
  getFormProps?(context: DataSourceFormContext): Record<string, unknown>
}

export type DataSourceFormState = {
  name: string
  type: DataSourceType
  config: Record<string, unknown>
  redactedSecretFields: string[]
}

export function defineDataSourceDefinition(
  definition: RegisteredDataSourceDefinition,
): RegisteredDataSourceDefinition {
  return {
    ...definition,
    formComponent: markRaw(definition.formComponent),
    ...(definition.sidebarResourceExtensionComponent
      ? { sidebarResourceExtensionComponent: markRaw(definition.sidebarResourceExtensionComponent) }
      : {}),
  }
}
