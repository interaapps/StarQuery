import ConfigForm from '@/datasources/convex/ConfigForm.vue'
import { defineDataSourceDefinition } from '@/datasources/shared/module'

export const convexDataSourceDefinition = defineDataSourceDefinition({
  type: 'convex',
  kind: 'resource',
  label: 'Convex',
  icon: 'stack-2',
  capabilities: {
    sqlQuery: false,
    queryConsole: true,
    tableBrowser: false,
    dataEditor: false,
    schemaEditor: false,
    resourceBrowser: true,
  },
  formComponent: ConfigForm,
  secretFields: ['adminKey', 'authToken'],
  createDefaultConfig() {
    return {
      deploymentUrl: '',
      adminKey: '',
      authToken: '',
    }
  },
  submissionIssue({ config, redactedSecretFields }) {
    if (!String(config.deploymentUrl ?? '').trim()) return { message: 'Enter the deployment URL.' }
    if (!String(config.adminKey ?? '').trim() && !redactedSecretFields.includes('adminKey'))
      return { message: 'Enter the admin key.' }
  },
  getFormProps({ redactedSecretFields }) {
    return { redactedSecretFields }
  },
})
