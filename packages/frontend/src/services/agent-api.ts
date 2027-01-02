import { z } from 'zod'
import { parseRedisCommand, isReadOnlyRedisTokens } from '../../../types/redis.mts'
import type { DataSourceType } from '@/types/datasources'

type Route = { method: string; path: string; input: string; write?: boolean }
const resources: Route = {
  method: 'GET',
  path: 'resources',
  input: 'params: {path?, search?, cursor?, limit?}',
}
const objectRoutes: Route[] = [
  resources,
  {
    method: 'POST',
    path: 'resources/versions',
    input: '{path} to list, {path, action:"restore", versionId} to restore',
  },
  { method: 'PUT', path: 'resources/object', write: true, input: '{path,text} upload UTF-8 text' },
  { method: 'DELETE', path: 'resources', write: true, input: '{paths:[path]}' },
]
const routes: Partial<Record<DataSourceType, Route[]>> = {
  redis: [
    resources,
    {
      method: 'POST',
      path: 'redis/query',
      input:
        '{command} one Redis data command, e.g. SET user:1 "hello" EX 120, TTL user:1, EXPIRE user:1 60',
    },
  ],
  mongodb: [
    resources,
    {
      method: 'POST',
      path: 'mongodb/query',
      input:
        '{database,collection,filter?,sort?,projection?,skip?,limit?} or mode=pipeline with pipeline array',
    },
    {
      method: 'POST',
      path: 'mongodb/document',
      input: '{database,collection,document}',
      write: true,
    },
    {
      method: 'PUT',
      path: 'mongodb/document',
      input: '{database,collection,id,document}',
      write: true,
    },
    {
      method: 'DELETE',
      path: 'mongodb/documents',
      input: '{database,collection,ids}',
      write: true,
    },
    ...['POST', 'DELETE'].map((method) => ({
      method,
      path: 'mongodb/collections',
      input: '{database,collection}',
      write: true,
    })),
  ],
  elasticsearch: [
    resources,
    {
      method: 'POST',
      path: 'elasticsearch/search',
      input: '{index,body,from?,size?,mode?: "inspect"}',
    },
    {
      method: 'POST',
      path: 'elasticsearch/save',
      write: true,
      input: '{index,inserted?:[document],updated?:[{id,document}],deleted?:[id]}',
    },
  ],
  convex: [
    resources,
    {
      method: 'POST',
      path: 'convex/query',
      input: '{functionType: "query" | "mutation" | "action", path, args}',
    },
  ],
  s3: objectRoutes,
  minio: objectRoutes,
  http: [],
}
const sqlRoutes: Route[] = [
  { method: 'GET', path: 'tables', input: '{}' },
  { method: 'GET', path: 'tables/:table', input: '{}' },
  {
    method: 'GET',
    path: 'tables/:table/rows',
    input: 'params: {page?,pageSize?,sortBy?,sortDirection?,where?}',
  },
  {
    method: 'POST',
    path: 'tables/:table/save',
    write: true,
    input: '{primaryKeys,insertedRows?,updatedRows?:[{original,changes}],deletedRows?}',
  },
  {
    method: 'POST',
    path: 'tables',
    write: true,
    input: '{name,columns:[{name,type,nullable?,primaryKey?,autoIncrement?}]}',
  },
  { method: 'DELETE', path: 'tables/:table', write: true, input: '{}' },
  { method: 'POST', path: 'saved-sql', write: true, input: '{name,kind:"script"|"view",query}' },
  { method: 'PUT', path: 'saved-sql/:entry', write: true, input: '{name,kind,query,revision}' },
  { method: 'DELETE', path: 'saved-sql/:entry', write: true, input: '{revision}' },
]
export function apiCatalog(type: DataSourceType) {
  return [
    ...(routes[type] ?? sqlRoutes),
    { method: 'GET', path: 'health', input: '{} to check the connection' },
  ]
}

const redisWrites = new Set(
  'SET SETEX PSETEX SETNX MSET MSETNX APPEND SETRANGE INCR INCRBY INCRBYFLOAT DECR DECRBY GETSET GETDEL GETEX DEL UNLINK EXPIRE EXPIREAT PEXPIRE PEXPIREAT PERSIST RENAME RENAMENX COPY HSET HMSET HSETNX HINCRBY HINCRBYFLOAT HDEL HEXPIRE HPERSIST LPUSH RPUSH LPOP RPOP LSET LREM LINSERT LTRIM LMOVE SADD SREM SMOVE SPOP ZADD ZREM ZINCRBY ZPOPMIN ZPOPMAX ZREMRANGEBYRANK ZREMRANGEBYSCORE XADD XDEL XTRIM SETBIT BITFIELD GEOADD PFADD'.split(
    ' ',
  ),
)
export function parseApiRequest(type: DataSourceType, args: Record<string, string>) {
  const route = apiCatalog(type).find((r) => r.path === args.path && r.method === args.method)
  if (!route)
    throw new Error(
      'Unsupported request. Use list_api and copy the method and path template exactly.',
    )
  let path = route.path
  if (path.includes(':')) {
    if (!args.id || /^\.{1,2}$|[\/\\\x00]/.test(args.id))
      throw new Error('Specify one table name or saved SQL id.')
    path = path.replace(/:[a-z]+$/, () => encodeURIComponent(args.id))
  } else if (args.id) throw new Error('Unexpected id.')
  const body = z.record(z.string(), z.unknown()).parse(JSON.parse(args.body ?? '{}'))
  let write = !!route.write
  if (path === 'redis/query') {
    const command = z.string().trim().min(1).max(32768).parse(body.command)
    const tokens = parseRedisCommand(command)
    write = !isReadOnlyRedisTokens(tokens)
    if (!tokens.length || (write && !redisWrites.has(tokens[0].toUpperCase())))
      throw new Error('Use a supported Redis data command.')
  }
  if (path === 'resources/versions') write = body.action === 'restore'
  if (path === 'convex/query') write = body.functionType !== 'query'
  if (route.method === 'GET') {
    if (
      Object.values(body).some(
        (v) => typeof v !== 'number' && typeof v !== 'string' && typeof v !== 'boolean',
      )
    )
      throw new Error('Use scalar query parameters.')
    if (body.where !== undefined) write = true
  }
  const upload = path === 'resources/object'
  if (upload && (typeof body.path !== 'string' || typeof body.text !== 'string'))
    throw new Error('Supply path and text.')
  return { method: route.method, path, body, write, upload }
}

type Row = Record<string, unknown>
function record(value: unknown): value is Row {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function asRows(value: unknown): Row[] {
  return (Array.isArray(value) ? value : [value]).map((v) => (record(v) ? v : { value: v }))
}
export function responseRows(data: unknown) {
  if (!record(data)) return asRows(data)
  if ('reply' in data) return asRows(data.reply)
  if ('value' in data) return asRows(data.value)
  if (Array.isArray(data.documents)) return asRows(data.documents.map((d) => d.document))
  if (Array.isArray(data.hits)) return asRows(data.hits.map((h) => ({ ...h.source, _id: h.id })))
  if (Array.isArray(data.rows)) return asRows(data.rows)
  if (record(data.preview))
    return asRows(data.preview.rows ?? data.preview.value ?? data.preview.text)
  if (Array.isArray(data.items)) return asRows(data.items)
  if (Array.isArray(data.versions)) return asRows(data.versions)
  return [data]
}

// Permissions may change while a dialog is open. Execute the reviewed plan only once.
export async function approvedOperation<T>(
  approval: { state: string },
  check: () => boolean,
  approve: () => Promise<boolean>,
  run: () => Promise<T>,
  production?: () => Promise<boolean>,
) {
  function recheck() {
    try {
      if (!check()) throw new Error('Workspace or permission changed. Do not retry.')
    } catch (error) {
      approval.state = 'expired'
      throw error
    }
  }
  recheck()
  if (!(await approve())) {
    if (approval.state !== 'expired') approval.state = 'declined'
    throw new Error('User declined. Do not retry.')
  }
  recheck()
  if (production && !(await production())) {
    approval.state = 'declined'
    throw new Error('Production request declined. Do not retry.')
  }
  recheck()
  approval.state = 'running'
  try {
    const output = await run()
    approval.state = 'executed'
    return output
  } catch {
    approval.state = 'unknown'
    throw new Error('Request failed or stopped. Verify the outcome. Do not retry.')
  }
}
