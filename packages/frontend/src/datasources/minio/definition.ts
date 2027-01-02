import ConfigForm from '@/datasources/minio/ConfigForm.vue'
import { defineDataSourceDefinition } from '@/datasources/shared/module'
import {
  transportIssue,
  createDefaultSshTunnelConfig,
  createDefaultTlsConfig,
  getTransportSecretFields,
} from '@/datasources/shared/transport'

export const minioDataSourceDefinition = defineDataSourceDefinition({
  type: 'minio',
  kind: 'objectStorage',
  label: 'MinIO',
  icon: 'bucket',
  capabilities: {
    sqlQuery: false,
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
  secretFields: [
    'secretKey',
    'sessionToken',
    ...getTransportSecretFields({ ssh: true, tls: true }),
  ],
  createDefaultConfig() {
    return {
      endPoint: '127.0.0.1',
      port: 9000,
      pathStyle: true,
      accessKey: '',
      secretKey: '',
      sessionToken: '',
      region: '',
      bucket: '',
      tls: createDefaultTlsConfig(),
      ssh: createDefaultSshTunnelConfig(),
    }
  },
  submissionIssue({ config, redactedSecretFields }) {
    if (!String(config.endPoint ?? '').trim()) return { message: 'Enter the storage endpoint.' }
    if (!(Number(config.port) > 0)) return { message: 'Enter a valid port.' }
    if (!String(config.accessKey ?? '').trim()) return { message: 'Enter the access key.' }
    if (!String(config.secretKey ?? '').trim() && !redactedSecretFields.includes('secretKey'))
      return { message: 'Enter the secret key.' }
    return transportIssue({ config, redactedSecretFields })
  },
  getFormProps({ redactedSecretFields }) {
    return { redactedSecretFields }
  },
})
