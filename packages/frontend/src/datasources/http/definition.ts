import { defineDataSourceDefinition } from '@/datasources/shared/module'
import { httpDefinition, newHttpConfig } from '../../../../types/http.mts'
import ConfigForm from './ConfigForm.vue'
import { httpIssue } from './validation'

export const httpDataSourceDefinition = defineDataSourceDefinition({
  ...httpDefinition,
  formComponent: ConfigForm,
  secretFields: ['credential'],
  createDefaultConfig: newHttpConfig,
  submissionIssue: ({ config, redactedSecretFields }) => httpIssue(config, redactedSecretFields),
  getFormProps: ({ redactedSecretFields }) => ({ redactedSecretFields }),
})
