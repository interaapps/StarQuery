// The editor, agent and server all use this catalog for capability checks.
export const blocks = {
  sql: ['Run SQL / CQL', 'file-type-sql', 'Database'],
  table: ['Read table', 'table', 'Database'],
  resource: ['Read resource', 'folders', 'Database'],
  branch: ['If / else', 'git-fork', 'Logic'],
  variable: ['Set variable', 'variable', 'Logic'],
  filter: ['Filter rows', 'filter', 'Transform'],
  sort: ['Sort rows', 'arrows-sort', 'Transform'],
  limit: ['Limit rows', 'list-numbers', 'Transform'],
  select: ['Select columns', 'columns', 'Transform'],
  distinct: ['Remove duplicates', 'layers-subtract', 'Transform'],
  aggregate: ['Aggregate', 'sum', 'Transform'],
  httpRead: ['Read endpoint', 'download', 'HTTP'],
  httpWrite: ['Send request', 'send', 'HTTP'],
  mongoFind: ['Find documents', 'search', 'MongoDB'],
  mongoInsert: ['Insert document', 'file-plus', 'MongoDB'],
  redisGet: ['Get key', 'key', 'Redis'],
  redisSet: ['Set key', 'keyframe', 'Redis'],
  elasticSearch: ['Search index', 'search', 'Elasticsearch'],
  elasticIndex: ['Index document', 'file-plus', 'Elasticsearch'],
  convexQuery: ['Query', 'function', 'Convex'],
  convexMutation: ['Mutation', 'edit', 'Convex'],
  convexAction: ['Action', 'bolt', 'Convex'],
  objectList: ['List objects', 'bucket', 'S3 / MinIO'],
  objectVersions: ['Object versions', 'history', 'S3 / MinIO'],
  objectPut: ['Upload text', 'cloud-upload', 'S3 / MinIO'],
} as const
export type Kind = keyof typeof blocks
export const kinds = Object.keys(blocks) as [Kind, ...Kind[]]
export const isLocal = (k: Kind) => ['Logic', 'Transform'].includes(blocks[k][2])
export const writes = (k: Kind) =>
  [
    'sql',
    'httpWrite',
    'mongoInsert',
    'redisSet',
    'elasticIndex',
    'convexMutation',
    'convexAction',
    'objectPut',
  ].includes(k)
export const jsonBody = (k: Kind) =>
  ['MongoDB', 'Elasticsearch', 'Convex', 'HTTP'].includes(blocks[k][2])
export const textBody = (k: Kind) => ['variable', 'redisSet', 'objectPut'].includes(k)
export function sourceMatches(k: Kind, type: string) {
  const group = blocks[k][2]
  return (
    group === 'Database' ||
    (group === 'S3 / MinIO' ? ['s3', 'minio'].includes(type) : group.toLowerCase() === type)
  )
}
export const canRepeat = (k: Kind) => k === 'sql' || (!isLocal(k) && k !== 'table')
export const operators = ['asc', 'desc', 'count', 'sum', 'avg', 'min', 'max'] as const
