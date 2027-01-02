const labels = {
  host: 'Host',
  database: 'Database name',
  user: 'Username',
  username: 'Username',
  password: 'Password',
  schema: 'Schema',
  uri: 'MongoDB URI',
  authSource: 'Authentication database',
  node: 'Node URL',
  apiKey: 'API key',
  index: 'Default index',
  baseUrl: 'Base URL',
  credential: 'Bearer token',
  deploymentUrl: 'Deployment URL',
  adminKey: 'Admin key',
  authToken: 'Auth token',
  endPoint: 'Endpoint',
  accessKey: 'Access key',
  secretKey: 'Secret key',
  sessionToken: 'Session token',
  region: 'Region',
  bucket: 'Bucket',
}
type Field = keyof typeof labels
const examples: Partial<Record<Field, string>> = {
  baseUrl: 'https://api.example.com',
  host: 'db.internal',
  database: 'analytics',
  user: 'reader',
  username: 'reader',
  endPoint: 'storage.example.com',
  deploymentUrl: 'https://example.convex.cloud',
  node: 'https://search.internal:9200',
}
const secrets = new Set<Field>([
  'password',
  'uri',
  'apiKey',
  'credential',
  'adminKey',
  'authToken',
  'accessKey',
  'secretKey',
  'sessionToken',
])
type Fields = {
  required: Field[]
  optional?: Field[]
}
type Driver = Fields & { label: string; port?: number }
const sql: Field[] = ['host', 'database', 'user', 'password']
const schema: Field[] = ['schema']
const optionalSql: Fields = { required: ['host'], optional: ['database', 'user', 'password'] }
const storage: Fields = {
  required: ['endPoint', 'accessKey', 'secretKey'],
  optional: ['region', 'bucket', 'sessionToken'],
}
export const drivers = {
  postgres: { label: 'PostgreSQL', port: 5432, required: sql },
  mysql: { label: 'MySQL', port: 3306, required: sql },
  mariadb: { label: 'MariaDB', port: 3306, required: sql },
  mssql: { label: 'Microsoft SQL Server', port: 1433, required: sql, optional: schema },
  oracle: { label: 'Oracle', port: 1521, required: sql, optional: schema },
  cockroachdb: { label: 'CockroachDB', port: 26257, required: sql, optional: schema },
  clickhouse: { label: 'ClickHouse', port: 8123, ...optionalSql },
  cassandra: { label: 'Cassandra', port: 9042, ...optionalSql },
  mongodb: { label: 'MongoDB', required: ['uri'] },
  redis: { label: 'Redis', port: 6379, required: ['host'], optional: ['username', 'password'] },
  elasticsearch: { label: 'Elasticsearch', required: ['node', 'apiKey'], optional: ['index'] },
  http: { label: 'HTTP / REST', required: ['baseUrl'], optional: ['credential'] },
  convex: { label: 'Convex', required: ['deploymentUrl', 'adminKey'], optional: ['authToken'] },
  s3: { label: 'S3', port: 443, ...storage },
  minio: { label: 'MinIO', port: 9000, ...storage },
} satisfies Record<string, Driver>

export type Source = {
  id: number
  name: string
  type: keyof typeof drivers
  prefix: string
  port?: number | ''
  values?: Partial<Record<Field, string>>
  mongoHost?: boolean
  elasticAuth?: 'apiKey' | 'password' | 'none'
  databaseIndex?: number | ''
  tls?: '' | 'disable' | 'require' | 'verify-ca' | 'verify-full'
  pathStyle?: boolean
}

// Use the same active fields for the form and the export, including alternate login methods.
export function connection(source: Source) {
  const { type } = source
  let { port, required, optional = [] }: Driver = drivers[type]
  // Existing environment-only drafts declared these credentials even for optional logins.
  if (!source.values && (type === 'clickhouse' || type === 'cassandra' || type === 'redis')) {
    required = type === 'redis' ? ['host', 'password'] : sql
    optional = []
  }
  if (type === 'mongodb' && source.mongoHost) {
    port = 27017
    required = ['host']
    optional = ['database', 'authSource', 'username', 'password']
  }
  if (type === 'elasticsearch' && source.elasticAuth && source.elasticAuth !== 'apiKey') {
    required = source.elasticAuth === 'password' ? ['node', 'username', 'password'] : ['node']
  }
  const database =
    type === 'cassandra' ? 'Keyspace' : type === 'oracle' ? 'Service name' : labels.database
  const fields = [...required, ...optional].map((key) => ({
    key,
    label: key === 'database' ? database : labels[key],
    secret: secrets.has(key),
    optional: optional.includes(key),
    placeholder: optional.includes(key) ? 'Optional' : (examples[key] ?? 'Set on server'),
    variable: source.prefix.trim() + '_' + key.replace(/[A-Z]/g, (c) => '_' + c).toUpperCase(),
  }))
  return { fields, port, tls: !['oracle', 'convex', 'http'].includes(type) }
}
export type Project = { id: number; name: string; sources: Source[] }
export type Grant = { project: number; source: number; level: 'read' | 'write' }
export type Role = { id: number; name: string; grants: Grant[] }
export type User = {
  id: number
  name: string
  email: string
  passwordEnv: string
  initialPassword?: string
  roles: number[]
  keyEnv: string
}
export type Setup = { projects: Project[]; roles: Role[]; users: User[] }

export function starter(): Setup {
  return {
    projects: [{ id: 1, name: 'Analytics', sources: [] }],
    roles: [{ id: 2, name: 'Analyst', grants: [{ project: 1, source: 0, level: 'read' }] }],
    users: [
      {
        id: 3,
        name: 'Administrator',
        email: 'admin@example.com',
        passwordEnv: 'ADMIN_PASSWORD',
        roles: [0],
        keyEnv: '',
      },
    ],
  }
}

export function slug(name: string) {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function generate(setup: Setup, { inlineSecrets = false, maskSecrets = false } = {}) {
  const issues = new Set<string>()
  const variables = new Map<string, string>()
  let hasSecrets = false
  function variable(name: string, value = '') {
    if (value) {
      hasSecrets = true
      if (/[\r\n\0]/.test(value)) {
        issues.add('Passwords, keys and URIs must fit on one line without null characters.')
        value = ''
      } else if (maskSecrets) value = '••••••••'
      if (inlineSecrets) return value
    }
    const key = name.trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || key.startsWith('STARQUERY_')) {
      issues.add('Use valid environment names outside the STARQUERY_ namespace.')
    }
    if (variables.has(key))
      issues.add('Choose distinct environment names for each credential and datasource.')
    variables.set(key, value)
    return { $env: key }
  }
  function check(keys: string[], label: string) {
    if (new Set(keys).size !== keys.length || keys.some((k) => !k || k.length > 255)) {
      issues.add('Use unique, non-empty ' + label + ' of up to 255 characters.')
    }
  }
  check(
    setup.projects.map((p) => slug(p.name)),
    'workspace slugs',
  )
  check(['admin', ...setup.roles.map((r) => slug(r.name))], 'role slugs (admin is reserved)')
  check(
    setup.users.map((u) => u.email.trim().toLowerCase()),
    'email addresses',
  )
  if (!setup.users.some((u) => u.roles.includes(0)))
    issues.add('Assign the Admin role to at least one user.')
  const projects = setup.projects.map((p) => {
    check(
      p.sources.map((s) => s.name.trim().toLowerCase()),
      'datasource names within each workspace',
    )
    const dataSources = p.sources.map((s) => {
      const prefix = s.prefix.trim()
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(prefix))
        issues.add('Each datasource needs a valid variable prefix.')
      const config: Record<string, unknown> = {}
      const { fields, port, tls } = connection(s)
      for (const field of fields) {
        const input = s.values?.[field.key] ?? ''
        const value = field.key === 'password' ? input : input.trim()
        if (!value && field.optional) continue
        config[field.key] = field.secret || !value ? variable(field.variable, value) : value
      }
      if (port && s.port !== undefined && s.port !== '') {
        if (!Number.isInteger(s.port) || s.port < 1 || s.port > 65535)
          issues.add('Ports must be between 1 and 65535.')
        config.port = s.port
      }
      if (s.type === 'http') {
        config.endpoints = [{ id: 'root', name: 'Root', path: '/', method: 'GET' }]
        if (config.credential) config.authType = 'bearer'
      }
      if (tls && s.tls) config.tls = { mode: s.tls }
      if (s.type === 'redis' && s.databaseIndex !== undefined && s.databaseIndex !== '') {
        if (!Number.isSafeInteger(s.databaseIndex) || s.databaseIndex < 0)
          issues.add('Redis database indexes must be non-negative integers.')
        config.database = s.databaseIndex
      }
      if (s.type === 's3' || s.type === 'minio') config.pathStyle = s.pathStyle
      if (s.type === 'mongodb' && s.mongoHost && config.password && !config.username)
        issues.add('Enter a MongoDB username when using a password.')
      if (s.type === 'cassandra' && config.password && !config.user)
        issues.add('Enter a Cassandra username when using a password.')
      return { name: s.name.trim(), type: s.type, config }
    })
    return { name: p.name.trim(), slug: slug(p.name), dataSources }
  })
  const roles = setup.roles.map((role) => {
    const access = role.grants.map((grant) => {
      const project = setup.projects.find((p) => p.id === grant.project)
      const source = project?.sources.find((s) => s.id === grant.source)
      if (!project || (grant.source && !source))
        issues.add('Select an existing workspace and datasource for each grant.')
      return {
        project: slug(project?.name ?? ''),
        dataSource: source?.name.trim(),
        level: grant.level,
      }
    })
    return { name: role.name.trim(), slug: slug(role.name), access }
  })
  const users = setup.users.map((u) => {
    const email = u.email.trim().toLowerCase()
    if (
      !/^(?!\.)(?!.*\.\.)[a-z0-9_+'\-.]*[a-z0-9_+\-]@([a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/.test(email)
    ) {
      issues.add('Enter a valid email address for each user.')
    }
    if (!u.name.trim()) issues.add('Enter a name for each user.')
    if (u.initialPassword && u.initialPassword.length < 8)
      issues.add('Initial user passwords must be at least eight characters long.')
    return {
      name: u.name.trim(),
      email,
      initialPassword: variable(u.passwordEnv, u.initialPassword),
      roles: u.roles.map((id) =>
        id ? slug(setup.roles.find((role) => role.id === id)?.name ?? '') : 'admin',
      ),
      apiKeys: u.keyEnv.trim()
        ? [{ name: 'Automation', token: variable(u.keyEnv), expiresAt: null }]
        : undefined,
    }
  })
  return {
    json: JSON.stringify({ projects, roles, users }, null, 2) + '\n',
    env: [...variables].map(([key, value]) => key + '=' + value + '\n').join(''),
    missing: [...variables.keys()].filter((key) => !variables.get(key)),
    hasSecrets,
    issues: [...issues],
  }
}
