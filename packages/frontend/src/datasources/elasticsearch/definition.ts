import ConfigForm from '@/datasources/elasticsearch/ConfigForm.vue'
import { defineDataSourceDefinition } from '@/datasources/shared/module'
import {
  transportIssue,
  createDefaultSshTunnelConfig,
  createDefaultTlsConfig,
  getTransportSecretFields,
} from '@/datasources/shared/transport'

export const elasticsearchDataSourceDefinition = defineDataSourceDefinition({
  type: 'elasticsearch',
  kind: 'search',
  label: 'Elasticsearch',
  icon: 'search',
  capabilities: {
    sqlQuery: false,
    tableBrowser: false,
    dataEditor: true,
    schemaEditor: false,
    resourceBrowser: true,
  },
  formComponent: ConfigForm,
  transportSupport: {
    ssh: true,
    tls: true,
  },
  secretFields: ['password', 'apiKey', ...getTransportSecretFields({ ssh: true, tls: true })],
  createDefaultConfig() {
    return {
      node: 'http://127.0.0.1:9200',
      username: '',
      password: '',
      apiKey: '',
      index: '',
      tls: createDefaultTlsConfig(),
      ssh: createDefaultSshTunnelConfig(),
    }
  },
  submissionIssue({ config, redactedSecretFields }) {
    const node = String(config.node ?? '').trim()
    if (!node) return { message: 'Enter a node URL.' }
    const mode = (config.tls as { mode?: string })?.mode ?? 'disable'
    if (mode !== 'disable' && !/^https:\/\//i.test(node))
      return { message: 'Use an HTTPS node URL when TLS is enabled.' }
    if (
      String(config.username ?? '').trim() &&
      !['apiKey', 'password'].some(
        (key) => String(config[key] ?? '').trim() || redactedSecretFields.includes(key),
      )
    )
      return { message: 'Enter a password or API key.' }
    return transportIssue({ config, redactedSecretFields })
  },
  getFormProps({ redactedSecretFields }) {
    return { redactedSecretFields }
  },
})
