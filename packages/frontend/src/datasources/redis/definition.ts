import ConfigForm from '@/datasources/redis/ConfigForm.vue'
import { defineDataSourceDefinition } from '@/datasources/shared/module'
import {
  transportIssue,
  createDefaultSshTunnelConfig,
  createDefaultTlsConfig,
  getTransportSecretFields,
} from '@/datasources/shared/transport'

export const redisDataSourceDefinition = defineDataSourceDefinition({
  type: 'redis',
  kind: 'resource',
  label: 'Redis',
  icon: 'database',
  capabilities: {
    sqlQuery: false,
    queryConsole: true,
    tableBrowser: false,
    dataEditor: false,
    schemaEditor: false,
    resourceBrowser: true,
  },
  formComponent: ConfigForm,
  transportSupport: {
    ssh: true,
    tls: true,
  },
  secretFields: ['password', ...getTransportSecretFields({ ssh: true, tls: true })],
  createDefaultConfig() {
    return {
      host: '127.0.0.1',
      port: 6379,
      username: '',
      password: '',
      database: 0,
      tls: createDefaultTlsConfig(),
      ssh: createDefaultSshTunnelConfig(),
    }
  },
  submissionIssue({ config, redactedSecretFields }) {
    if (!String(config.host ?? '').trim()) return { message: 'Enter a host.' }
    if (!(Number(config.port) > 0)) return { message: 'Enter a valid port.' }
    return transportIssue({ config, redactedSecretFields })
  },
  getFormProps({ redactedSecretFields }) {
    return { redactedSecretFields }
  },
})
