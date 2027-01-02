import ConfigForm from '@/datasources/s3/ConfigForm.vue'
import { defineDataSourceDefinition } from '@/datasources/shared/module'
import {
  transportIssue,
  createDefaultSshTunnelConfig,
  createDefaultTlsConfig,
  getTransportSecretFields,
} from '@/datasources/shared/transport'

export const s3DataSourceDefinition = defineDataSourceDefinition({
  type: 's3',
  kind: 'objectStorage',
  label: 'S3',
  icon: 'cloud',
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
      endPoint: 's3.amazonaws.com',
      port: 443,
      pathStyle: false,
      accessKey: '',
      secretKey: '',
      sessionToken: '',
      region: 'eu-central-1',
      bucket: '',
      tls: {
        ...createDefaultTlsConfig(),
        mode: 'require',
      },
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
