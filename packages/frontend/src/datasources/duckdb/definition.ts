import ConfigForm from '@/datasources/duckdb/ConfigForm.vue'
import { defineDataSourceDefinition } from '@/datasources/shared/module'

export const duckDbDataSourceDefinition = defineDataSourceDefinition({
  type: 'duckdb',
  kind: 'sql',
  label: 'DuckDB',
  icon: 'database',
  localOnly: true,
  capabilities: {
    sqlQuery: true,
    tableBrowser: true,
    dataEditor: true,
    schemaEditor: true,
    tableCreate: true,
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
