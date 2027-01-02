import ConfigForm from '@/datasources/sqlite/ConfigForm.vue'
import { defineDataSourceDefinition } from '@/datasources/shared/module'

export const sqliteDataSourceDefinition = defineDataSourceDefinition({
  type: 'sqlite',
  kind: 'sql',
  label: 'SQLite',
  icon: 'database',
  localOnly: true,
  capabilities: {
    sqlQuery: true,
    tableBrowser: true,
    dataEditor: true,
    schemaEditor: true,
    resourceBrowser: false,
  },
  formComponent: ConfigForm,
  secretFields: [],
  createDefaultConfig() {
    return {
      filePath: '',
    }
  },
  submissionIssue({ config }) {
    if (!String(config.filePath ?? '').trim()) return { message: 'Enter a database file path.' }
  },
})
