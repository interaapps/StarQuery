import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { connection, drivers, generate, starter } from '../../../../docs/.vitepress/theme/initial-config.mts'
import { listAvailableDataSourceDefinitions } from '../datasources/definitions.ts'
import { createPasswordHash, verifyPasswordHash } from '../auth/passwords.ts'
import {
  dataSourceReadPermissionTargets,
  dataSourceWritePermissionTargets,
  hasAnyPermission,
} from '../auth/permissions.ts'
import { createRawAuthToken } from '../auth/tokens.ts'
import { startBackendServer } from '../server.ts'
import { parseBootstrapConfig } from './load-bootstrap-config.ts'

const env = {
  HOST: '127.0.0.1',
  PORT: '0',
  STARQUERY_MODE: 'hosted',
  STARQUERY_META_DRIVER: 'sqlite',
  STARQUERY_META_SQLITE_PATH: ':memory:',
  STARQUERY_BOOTSTRAP_CONFIG_PATH: fileURLToPath(new URL('../../../../examples/bootstrap.json', import.meta.url)),
  ADMIN_EMAIL: 'admin@example.org',
  ADMIN_PASSWORD: 'first-password',
  ANALYST_EMAIL: 'analyst@example.org',
  ANALYST_PASSWORD: 'other-password',
  REPORTING_HOST: 'db.example.org',
  REPORTING_PASSWORD: 'private-value',
}

test('bootstrap validates before writing and does not print credentials', () => {
  const parse = (input: unknown) => parseBootstrapConfig(input, 'hosted', env)
  assert.throws(() => parse({ user: [] }), /user/)
  assert.throws(() => parse({ roles: [{ name: 'DBA' }, { name: 'Dba!' }] }), /duplicate/)
  assert.throws(() => parse({ users: [{ name: 'a', email: 'a@example.org', password: { $env: 'EMPTY' } }] }), /EMPTY/)
  assert.throws(
    () => parse({ projects: [{ name: 'db', dataSources: [{ name: 'file', type: 'sqlite', config: {} }] }] }),
    /unavailable/,
  )
  assert.throws(
    () =>
      parse({
        projects: [
          {
            name: 'db',
            dataSources: [{ name: 'pg', type: 'postgres', config: { password: { $env: 'REPORTING_PASSWORD' } } }],
          },
        ],
      }),
    (error) => {
      assert.match(String(error), /invalid postgres/)
      assert.doesNotMatch(String(error), /private-value/)
      return true
    },
  )
})

test('the example boots a usable instance and preserves password changes on restart', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'starquery-boot-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const options = { ...env, STARQUERY_META_SQLITE_PATH: join(dir, 'meta.db') }
  const first = await startBackendServer({}, options)
  t.after(() => first.close())
  const [project] = await first.metaStore.listProjects()
  const [source] = await first.metaStore.listDataSources(project.id)
  assert.equal(source.config.password, env.REPORTING_PASSWORD)
  const analyst = await first.metaStore.getUserByEmail(env.ANALYST_EMAIL)
  const password = createPasswordHash('changed-password')
  await first.metaStore.updateUser(analyst.id, { passwordHash: password.hash, passwordSalt: password.salt })
  await first.close()

  const { metaStore, url, close } = await startBackendServer({}, options)
  t.after(close)
  assert.deepEqual(await metaStore.listProjects(), [project])
  assert.deepEqual(await metaStore.listDataSources(project.id), [source])
  assert.equal(await metaStore.countUsers(), 2)
  const user = await metaStore.getUserWithRoles(analyst.id)
  assert.ok(verifyPasswordHash('changed-password', user.passwordSalt, user.passwordHash))
  assert.equal(user.roles.length, 1)
  assert.ok(hasAnyPermission(user.roles[0].permissions, dataSourceReadPermissionTargets(project.id, source.id)))
  assert.ok(!hasAnyPermission(user.roles[0].permissions, dataSourceWritePermissionTargets(project.id, source.id)))

  const login = await fetch(url + '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD }),
  })
  assert.equal(login.status, 200)
  const headers = { authorization: 'Bearer ' + ((await login.json()) as { token: string }).token }
  const get = async (path: string) => {
    const response = await fetch(url + '/api/admin/' + path, { headers })
    assert.equal(response.status, 200)
    const result = await response.text()
    assert.doesNotMatch(result, /private-value|passwordHash|passwordSalt|tokenHash/)
    return JSON.parse(result)
  }
  assert.equal((await get('users?size=1&page=2')).records[0].roles[0].slug, 'analyst')
  assert.equal((await get('users?q=ADMIN&filter=active')).total, 1)
  assert.equal((await get('users?roleId=' + user.roles[0].id)).total, 1)
  assert.equal((await get('roles?filter=assigned')).records[0].members, 1)
  assert.equal((await get('api-keys')).total, 0)
  assert.equal((await get('summary')).bootstrap.users, 2)
  assert.equal((await get('updates')).status, 'disabled')
  assert.equal((await fetch(url + '/api/admin/updates')).status, 401)
  assert.equal((await get('options')).dataSources[0].config, undefined)
  assert.equal((await fetch(url + '/api/admin/users?size=101', { headers })).status, 400)
  assert.equal((await fetch(url + '/api/admin/users')).status, 401)
})

test('invalid references roll back all writes, including defaults and changes to existing rows', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'starquery-rollback-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'bootstrap.json')
  const options = { ...env, STARQUERY_META_SQLITE_PATH: join(dir, 'meta.db'), STARQUERY_BOOTSTRAP_CONFIG_PATH: file }
  const admin = { name: 'Admin', email: env.ADMIN_EMAIL, roles: ['admin'], password: env.ADMIN_PASSWORD }
  const config = { projects: [{ name: 'Main' }], users: [admin] }
  const write = (value: unknown) => writeFile(file, JSON.stringify(value))
  await write({ ...config, users: [{ ...admin, roles: ['missing'] }] })
  await assert.rejects(startBackendServer({}, options), /unknown role/)
  await write({ users: [{ ...admin, roles: [] }] })
  await assert.rejects(startBackendServer({}, options), /enabled admin/)
  await write({ ...config, projects: [{ name: 'Other' }] })
  const first = await startBackendServer({}, options)
  t.after(() => first.close())
  assert.deepEqual(
    (await first.metaStore.listProjects()).map((p) => p.name),
    ['Other'],
  )
  await first.close()

  await write({
    ...config,
    projects: [{ name: 'New name', slug: 'other' }],
    roles: [{ name: 'Broken', access: [{ project: 'other', dataSource: 'unknown', level: 'read' }] }],
  })
  await assert.rejects(startBackendServer({}, options), /unknown datasource/)
  const server = await startBackendServer({}, { ...options, STARQUERY_BOOTSTRAP_CONFIG_PATH: undefined })
  t.after(() => server.close())
  assert.deepEqual(
    (await server.metaStore.listProjects()).map((p) => p.name),
    ['Other'],
  )
})

test('declared API keys are scoped to one datasource and rotate by owner and name', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'starquery-key-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'bootstrap.json')
  const old = createRawAuthToken()
  const next = createRawAuthToken()
  await writeFile(
    file,
    JSON.stringify({
      projects: [
        {
          name: 'Logs',
          dataSources: ['One', 'Two'].map((name) => ({
            name,
            type: 'postgres',
            config: { host: 'db', user: 'test', password: 'pass', database: 'logs' },
          })),
        },
      ],
      users: [
        { name: 'Admin', email: env.ADMIN_EMAIL, roles: ['admin'], password: env.ADMIN_PASSWORD },
        {
          name: 'Bot',
          email: 'bot@example.org',
          access: [{ project: 'logs', dataSource: 'One', level: 'read' }],
          apiKeys: [{ name: 'CI', token: { $env: 'KEY' }, expiresAt: null }],
        },
      ],
    }),
  )
  const start = (KEY: string) =>
    startBackendServer(
      {},
      {
        ...env,
        KEY,
        STARQUERY_META_SQLITE_PATH: join(dir, 'meta.db'),
        STARQUERY_BOOTSTRAP_CONFIG_PATH: file,
      },
    )
  const first = await start(old.raw)
  await first.close()
  const second = await start(next.raw)
  await second.close()
  const { metaStore, url, close } = await start(next.raw)
  t.after(close)
  assert.equal(await metaStore.getAuthTokenByHash(old.hash), null)
  const bot = await metaStore.getUserByEmail('bot@example.org')
  assert.equal((await metaStore.listAuthTokens(bot.id)).length, 1)
  const [project] = await metaStore.listProjects()
  const [one, two] = await metaStore.listDataSources(project.id)
  assert.ok(hasAnyPermission(bot.permissions, dataSourceReadPermissionTargets(project.id, one.id)))
  assert.ok(!hasAnyPermission(bot.permissions, dataSourceReadPermissionTargets(project.id, two.id)))
  const headers = { authorization: 'Bearer ' + next.raw }
  assert.equal((await fetch(url + '/api/projects', { headers })).status, 200)
  assert.equal((await fetch(url + '/api/admin/summary', { headers })).status, 403)
  assert.equal((await fetch(url + '/api/admin/updates?refresh=true', { headers })).status, 403)
  const keys = await metaStore.admin().apiKeys({ q: 'bot', page: 1, size: 20, filter: 'active' })
  assert.equal(keys.records[0].token.tokenPrefix, next.prefix)
})

test('the docs generator supports server variables and keeps references stable on rename', () => {
  const setup = starter()
  const project = setup.projects[0]
  project.name = 'New workspace'
  project.sources = (Object.keys(drivers) as (keyof typeof drivers)[]).map((type, i) => ({
    id: i + 10,
    name: type,
    type,
    prefix: 'SOURCE_' + i,
  }))
  setup.roles[0].grants[0].source = project.sources[0].id
  setup.users[0].keyEnv = 'BOT_TOKEN'
  const output = generate(setup)
  assert.deepEqual(output.issues, [])
  const values = Object.fromEntries(
    output.env
      .trim()
      .split('\n')
      .map((line) => [line.slice(0, -1), 'test-value']),
  )
  for (const key of Object.keys(values))
    if (key.endsWith('_BASE_URL')) values[key] = 'https://api.example.com'
  values.BOT_TOKEN = createRawAuthToken().raw
  const parsed = parseBootstrapConfig(JSON.parse(output.json), 'hosted', values)
  assert.equal(parsed.projects[0].dataSources.length, Object.keys(drivers).length)
  assert.deepEqual(parsed.roles[0].access, [{ project: 'new-workspace', dataSource: 'postgres', level: 'read' }])
  setup.users[0].roles = []
  assert.match(generate(setup).issues.join(), /Admin/)
  project.sources[0].prefix = 'bad prefix'
  assert.match(generate(setup).issues.join(), /prefix/)
})

test('every hosted driver accepts filled connection fields and uses the advertised default port', () => {
  const setup = starter()
  const hosted = listAvailableDataSourceDefinitions('hosted').map((driver) => driver.type)
  assert.deepEqual(Object.keys(drivers).sort(), hosted.sort())
  setup.users[0].initialPassword = 'first-sign-in'
  for (const type of Object.keys(drivers) as (keyof typeof drivers)[]) {
    const values: Record<string, string> = {}
    const source = { id: 4, name: type, type, prefix: 'TEST', values }
    setup.projects[0].sources = [source]
    const { fields, port } = connection(source)
    for (const field of fields) values[field.key] = (field.secret ? 'secret-' : 'example-') + field.key
    if (type === 'http') values.baseUrl = 'https://api.example.com'
    const output = generate(setup)
    assert.deepEqual(output.issues, [])
    assert.deepEqual(output.missing, [])
    assert.doesNotMatch(output.json, /secret-/)
    const variables = Object.fromEntries(
      output.env
        .trim()
        .split('\n')
        .map((line) => line.split('=')),
    )
    const parsed = parseBootstrapConfig(JSON.parse(output.json), 'hosted', variables)
    const config = parsed.projects[0].dataSources[0].config
    for (const [key, value] of Object.entries(values)) assert.equal(config[key], value, type + '.' + key)
    if (port) assert.equal(config.port, port)
  }
})

test('generated files bootstrap the exact database credentials and keep previews masked', async (t) => {
  const setup = starter()
  const values = { host: 'db.internal', database: 'sales', user: 'reader', password: ' p=a$$ #word "ä" ' }
  setup.projects[0].sources.push({
    id: 4,
    name: 'Reports',
    type: 'postgres',
    prefix: 'REPORTS',
    port: 5433,
    tls: 'verify-full',
    values,
  })
  setup.users[0].initialPassword = 'first-sign-in'
  const output = generate(setup)
  assert.deepEqual(output.issues, [])
  assert.deepEqual(output.missing, [])
  assert.equal(output.env, 'REPORTS_PASSWORD=' + values.password + '\nADMIN_PASSWORD=first-sign-in\n')
  assert.doesNotMatch(output.json, /first-sign-in|p=a/)
  assert.doesNotMatch(generate(setup, { maskSecrets: true }).env, /first-sign-in|p=a/)
  const dir = await mkdtemp(join(tmpdir(), 'starquery-docs-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'bootstrap.json')
  await writeFile(file, output.json)
  const variables = Object.fromEntries(
    output.env
      .trimEnd()
      .split('\n')
      .map((line) => {
        const equals = line.indexOf('=')
        return [line.slice(0, equals), line.slice(equals + 1)]
      }),
  )
  const server = await startBackendServer({}, { ...env, ...variables, STARQUERY_BOOTSTRAP_CONFIG_PATH: file })
  t.after(server.close)
  const [project] = await server.metaStore.listProjects()
  const [source] = await server.metaStore.listDataSources(project.id)
  assert.equal(source.name, 'Reports')
  for (const [key, value] of Object.entries(values)) assert.equal(source.config[key], value)
  assert.equal(source.config.port, 5433)
  assert.deepEqual(source.config.tls, { mode: 'verify-full' })
  const admin = await server.metaStore.getUserByEmail(setup.users[0].email)
  assert.ok(verifyPasswordHash(setup.users[0].initialPassword, admin.passwordSalt, admin.passwordHash))

  const inline = generate(setup, { inlineSecrets: true })
  assert.equal(inline.env, '')
  assert.doesNotMatch(generate(setup, { inlineSecrets: true, maskSecrets: true }).json, /first-sign-in|p=a/)
  const parsed = parseBootstrapConfig(JSON.parse(inline.json), 'hosted', {})
  assert.equal(parsed.projects[0].dataSources[0].config.password, values.password)
  assert.equal(parsed.users[0].initialPassword, setup.users[0].initialPassword)
})

test('the generator only exports active driver settings and flags unrepresentable values', () => {
  const setup = starter()
  setup.projects[0].sources = [
    { id: 4, name: 'Cache', type: 'redis', prefix: 'CACHE', databaseIndex: 0, values: { host: 'cache' } },
    {
      id: 5,
      name: 'Documents',
      type: 'mongodb',
      prefix: 'DOCS',
      mongoHost: true,
      values: { uri: 'unused-uri', database: 'app', authSource: 'admin', username: 'app', password: 'db-password' },
    },
    {
      id: 6,
      name: 'Search',
      type: 'elasticsearch',
      prefix: 'SEARCH',
      elasticAuth: 'password',
      values: { node: 'https://search', username: 'reader', password: 'search-password', apiKey: 'unused-key' },
    },
  ]
  const output = generate(setup)
  assert.deepEqual(output.issues, [])
  assert.deepEqual(output.missing, ['DOCS_HOST', 'ADMIN_PASSWORD'])
  assert.doesNotMatch(output.env + output.json, /unused|CACHE_PASSWORD|SEARCH_API_KEY|DOCS_URI/)
  const json = JSON.parse(output.json)
  assert.deepEqual(json.projects[0].dataSources[0].config, { host: 'cache', database: 0 })
  const [cache, docs, search] = setup.projects[0].sources
  cache.databaseIndex = -1
  docs.values.password = 'secret\nOTHER=unsafe'
  search.prefix = 'DOCS'
  setup.users[0].initialPassword = 'short'
  const invalid = generate(setup)
  assert.match(invalid.issues.join(), /indexes/)
  assert.match(invalid.issues.join(), /one line/)
  assert.match(invalid.issues.join(), /distinct/)
  assert.match(invalid.issues.join(), /eight/)
  assert.doesNotMatch(invalid.env, /OTHER=/)
})

test('admin changes protect the last admin and keep user status and API keys consistent', async (t) => {
  const { url, metaStore, close } = await startBackendServer({}, env)
  t.after(close)
  const admin = await metaStore.getUserByEmail(env.ADMIN_EMAIL)
  const role = await metaStore.getRoleBySlug('admin')
  const session = createRawAuthToken()
  await metaStore.createAuthToken({
    userId: admin.id,
    kind: 'session',
    name: 'Test',
    storage: 'session',
    tokenHash: session.hash,
    tokenPrefix: session.prefix,
  })
  const request = (path: string, method = 'GET', body?: unknown) =>
    fetch(url + '/api/admin/' + path, {
      method,
      headers: { authorization: 'Bearer ' + session.raw, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  assert.equal((await request('roles/' + role.id, 'PUT', { permissions: [] })).status, 400)
  assert.equal((await request('users/' + admin.id, 'DELETE')).status, 400)
  const input = { name: 'New', email: 'new@example.com', disabled: true, password: 'new-password' }
  assert.equal((await request('users', 'POST', { ...input, roleIds: ['missing'] })).status, 400)
  assert.equal((await request('users', 'POST', input)).status, 201)
  const created = await metaStore.getUserByEmail(input.email)
  assert.equal(created.disabled, true)
  assert.equal((await request('users/' + created.id + '/api-keys', 'POST', { name: 'test' })).status, 400)
  assert.equal((await request('users/' + created.id, 'PUT', { disabled: false })).status, 200)
  assert.equal((await request('users/' + created.id + '/api-keys', 'POST', { name: 'test' })).status, 201)
  const listing = await request('api-keys?filter=active')
  const data = (await listing.json()) as { records: { email: string; id: string }[] }
  assert.equal(data.records.length, 1)
  assert.equal(data.records[0].email, input.email)
  assert.doesNotMatch(JSON.stringify(data), /"token"|tokenHash/)
  assert.equal((await request('api-keys/' + data.records[0].id, 'DELETE')).status, 200)
  assert.equal((await metaStore.listAuthTokens(created.id)).length, 0)
  assert.doesNotMatch(await (await request('bootstrap')).text(), /private-value|passwordHash|tokenHash/)
})
