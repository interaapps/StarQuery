import ConfigForm from '@/datasources/mongodb/ConfigForm.vue'
import MongoDbSidebarResourceExtension from '@/datasources/mongodb/components/MongoDbSidebarResourceExtension.vue'
import { defineDataSourceDefinition } from '@/datasources/shared/module'
import {
  transportIssue,
  createDefaultSshTunnelConfig,
  createDefaultTlsConfig,
  getTransportSecretFields,
} from '@/datasources/shared/transport'

export const mongodbDataSourceDefinition = defineDataSourceDefinition({
  type: 'mongodb',
  kind: 'resource',
  label: 'MongoDB',
  icon: 'brand-mongodb',
  capabilities: {
    sqlQuery: false,
    tableBrowser: false,
    dataEditor: true,
    schemaEditor: false,
    resourceBrowser: true,
  },
  formComponent: ConfigForm,
  sidebarResourceExtensionComponent: MongoDbSidebarResourceExtension,
  transportSupport: {
    ssh: true,
    tls: true,
  },
  secretFields: ['password', ...getTransportSecretFields({ ssh: true, tls: true })],
  createDefaultConfig() {
    return {
      uri: '',
      host: '127.0.0.1',
      port: 27017,
      username: '',
      password: '',
      database: 'admin',
      authSource: '',
      tls: createDefaultTlsConfig(),
      ssh: createDefaultSshTunnelConfig(),
    }
  },
  submissionIssue({ config, redactedSecretFields }) {
    const uri = String(config.uri ?? '').trim()
    if (!uri && !String(config.host ?? '').trim())
      return { message: 'Enter a MongoDB URI or a host.' }
    if (!uri && !(Number(config.port) > 0)) return { message: 'Enter a valid port.' }
    if (uri && (config.ssh as { enabled?: boolean })?.enabled === true)
      return { message: 'Use host and port or disable the SSH tunnel for a MongoDB URI.' }
    return transportIssue({ config, redactedSecretFields })
  },
  getFormProps({ redactedSecretFields }) {
    return { redactedSecretFields }
  },
})
