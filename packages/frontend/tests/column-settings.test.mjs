import test from 'node:test'
import assert from 'node:assert/strict'
import {
  columnScope,
  jsonFields,
  objectTemplate,
  languages,
  relationError,
  resolveRelation,
} from '../src/components/table/column-settings.ts'
import { resolveObjectStorageInitialState } from '../src/datasources/shared-object-storage/browser.ts'
import { highlight } from '../src/services/syntax-highlight.ts'

const storage = { sourceType: 's3', sourceId: 'files', target: '{{value}}' }
const visible = () => false
const getPath = (value, target = '{{value}}') =>
  resolveRelation({ ...storage, target }, 'photo', { photo: value }, visible)?.path

test('column settings follow a local table across restarts but are isolated per schema, source, user and workspace', () => {
  const table = {
    serverId: 'local-computer',
    serverUrl: 'http://localhost:2020',
    projectId: 'alpha',
    sourceId: 'main',
    tableName: 'users',
  }
  const key = columnScope(table, 'one', 'public')
  assert.equal(key, columnScope({ ...table, serverUrl: 'http://localhost:4040' }, 'one', 'public'))
  for (const change of [
    { sourceId: 'other' },
    { projectId: 'other' },
    { serverId: 'other' },
    { tableName: 'other' },
  ]) {
    assert.notEqual(key, columnScope({ ...table, ...change }, 'one', 'public'))
  }
  assert.notEqual(key, columnScope(table, 'two', 'public'))
  assert.notEqual(key, columnScope(table, 'one', 'private'))
  const hosted = { ...table, serverId: 'hosted' }
  assert.notEqual(columnScope(hosted), columnScope({ ...hosted, serverUrl: 'https://elsewhere' }))
})

test('S3 object links handle full URIs, bucket paths and literal keys with special characters', () => {
  const path = 'media/folder/über 20% + #?.txt'
  assert.equal(getPath('s3://' + path), path)
  assert.equal(getPath('/' + path), path)
  assert.equal(getPath('über 20% + #?.txt', 'media/folder/{{value}}'), path)
  assert.equal(getPath('a//b', 'media/{{value}}'), 'media/a//b')
  assert.equal(getPath('https://example.com/image'), undefined)
  assert.equal(getPath('no-bucket.txt'), undefined)
  assert.deepEqual(resolveObjectStorageInitialState(path), {
    containerPath: 'media/folder/',
    selectedPath: path,
  })
  assert.deepEqual(resolveObjectStorageInitialState('media/folder/'), {
    containerPath: 'media/folder/',
    selectedPath: '',
  })
  assert.deepEqual(resolveObjectStorageInitialState('', 'media'), {
    containerPath: 'media/',
    selectedPath: '',
  })
})

test('path templates are single-pass and never interpolate missing, inherited or masked fields', () => {
  const link = { ...storage, sourceType: 'minio', target: 'media/{{row.owner}}/{{value}}' }
  const row = { owner: 0, key: '{{row.secret}}.txt', secret: 'private' }
  assert.equal(resolveRelation(link, 'key', row, visible).path, 'media/0/{{row.secret}}.txt')
  for (const name of ['owner', 'key']) {
    assert.equal(
      resolveRelation(link, 'key', row, (f) => f === name),
      undefined,
    )
  }
  for (const owner of [null, undefined, '', {}, []]) {
    assert.equal(resolveRelation(link, 'key', { ...row, owner }, visible), undefined)
  }
  assert.equal(
    resolveRelation(
      link,
      'key',
      Object.assign(Object.create({ owner: 'private' }), { key: 'doc' }),
      visible,
    ),
    undefined,
  )
  assert.match(relationError(link, ['key']), /owner/)
  assert.match(relationError({ ...link, target: 'bucket/{{bad}}/{{value}}' }), /row.column/)
  assert.match(relationError({ ...link, target: 'bucket/static' }), /value/)
})

test('lookup targets preserve scalar types and keep query values separate from syntax', () => {
  const resolve = (sourceType, target, value, field = 'id', objectId = false) =>
    resolveRelation(
      { sourceType, sourceId: 'test', target, field, objectId },
      'v',
      { v: value },
      visible,
    )
  assert.equal(resolve('sqlite', 'accounts', false).value, false)
  assert.equal(resolve('redis', 'user:{{value}}', 0).path, 'user:0')
  assert.equal(resolve('convex', 'accounts', 'abc/d').path, 'accounts/_doc/abc%2Fd')
  assert.deepEqual(JSON.parse(resolve('mongodb', 'db/users', '{"$ne":1}').filter), {
    id: { $eq: '{"$ne":1}' },
  })
  assert.equal(resolve('mongodb', 'db/users', 'user', '$where'), undefined)
  assert.equal(resolve('mongodb', 'db/users', 'bad', '_id', true), undefined)
  assert.deepEqual(JSON.parse(resolve('elasticsearch', 'events', 12).filter), {
    query: { term: { id: 12 } },
  })
  assert.equal(resolve('postgres', 'people', null), undefined)
})

test('table highlighting supports the available languages and escapes HTML as source', () => {
  for (const language of Object.keys(languages))
    assert.equal(typeof highlight('text', language), 'string', language)
  assert.match(highlight('{"enabled":true}', 'json'), /hljs-attr/)
  assert.match(highlight('# Hello', 'markdown'), /hljs-section/)
  const html = highlight('<img src=x onerror="alert(1)"><script>1</script>', 'html')
  assert.match(html, /hljs-tag/)
  assert.doesNotMatch(html, /<img|<script/)
  assert.equal(highlight('<script>', 'unknown'), undefined)
  assert.equal(highlight('x'.repeat(80001), 'html'), undefined)
})

test('S3 recognizes bucket and path pairs in native JSON and JSON stored in TEXT', () => {
  const data = { bucket: 'assets', path: 'docs/Überblick 2026.pdf' }
  const template = '{{value.bucket}}/{{value.path}}'
  for (const item of [data, JSON.stringify(data)]) {
    assert.equal(objectTemplate(jsonFields(item, visible)), template)
    assert.equal(getPath(item, template), 'assets/docs/Überblick 2026.pdf')
  }
  const nested = { object: data, meta: { id: '42' } }
  const target = objectTemplate(jsonFields(nested, visible))
  assert.equal(target, '{{value.object.bucket}}/{{value.object.path}}')
  assert.equal(getPath(JSON.stringify(nested), target), 'assets/docs/Überblick 2026.pdf')
  assert.equal(
    objectTemplate(jsonFields({ bucket: 'a', other: { path: 'b' } }, visible)),
    undefined,
  )
  assert.equal(
    getPath({ bucket: 'media', path: '{{row.password}}.png' }, template),
    'media/{{row.password}}.png',
  )
})

test('JSON links support array indices, literal field names and other columns', () => {
  const cell = JSON.stringify({ files: [{ 'file.name': 'a.txt' }, { 'file.name': 'b.txt' }] })
  const paths = jsonFields(cell, visible)
  assert.deepEqual(paths, ['value.files[0]["file.name"]', 'value.files[1]["file.name"]'])
  const link = { ...storage, target: '{{row.bucket}}/{{value.files[1]["file.name"]}}' }
  assert.equal(
    resolveRelation(link, 'object', { bucket: 'images', object: cell }, visible).path,
    'images/b.txt',
  )
  assert.equal(getPath([{ x: 'abc' }], 'files/{{value[0].x}}'), 'files/abc')
  assert.equal(getPath([{ x: 'abc' }], 'files/{{value[1].x}}'), undefined)
  assert.equal(getPath([{ x: 'abc' }], 'files/{{value.length}}'), undefined)
  assert.match(relationError({ ...storage, target: 'media/{{value.files[*]}}' }), /value.path/)
  assert.match(relationError({ ...storage, target: 'media/{{value..x}}' }), /value.path/)
})

test('malformed, incomplete and masked JSON fields produce no destination', () => {
  const target = '{{value.bucket}}/{{value.path}}'
  for (const cell of [
    '{',
    null,
    {},
    'null',
    'no JSON',
    { bucket: 'x', path: null },
    { bucket: 'x', path: {} },
    { bucket: 'x', path: [] },
  ])
    assert.equal(getPath(cell, target), undefined)
  assert.equal(getPath({}, 'images/{{value.constructor.name}}'), undefined)
  const data = { bucket: 'media', path: 'hidden', password: { key: 'redacted' } }
  const masked = (k) => ['path', 'password'].includes(k)
  assert.deepEqual(jsonFields(data, masked), ['value.bucket'])
  assert.equal(resolveRelation({ ...storage, target }, 'asset', { asset: data }, masked), undefined)
  assert.equal(
    resolveRelation(
      { ...storage, target: 'media/{{value.password.key}}' },
      'asset',
      { asset: data },
      masked,
    ),
    undefined,
  )
  assert.equal(
    jsonFields(
      Array.from({ length: 10000 }, () => 1),
      visible,
    ).length,
    60,
  )
})

test('lookup relations select typed JSON values for SQL, search and Redis', () => {
  const data = { info: { id: 0, enabled: false } }
  const link = {
    sourceType: 'sqlite',
    sourceId: 'people',
    valuePath: 'value.info.id',
    target: 'users',
    field: 'id',
  }
  assert.equal(resolveRelation(link, 'data', { data }, visible).value, 0)
  assert.equal(
    resolveRelation(
      { ...link, sourceType: 'redis', target: 'user:{{value.info.id}}', valuePath: undefined },
      'data',
      { data },
      visible,
    ).path,
    'user:0',
  )
  const search = resolveRelation(
    { ...link, sourceType: 'elasticsearch', valuePath: 'value.info.enabled' },
    'data',
    { data: JSON.stringify(data) },
    visible,
  )
  assert.deepEqual(JSON.parse(search.filter), { query: { term: { id: false } } })
  assert.equal(
    resolveRelation({ ...link, valuePath: 'value.info' }, 'data', { data }, visible),
    undefined,
  )
  assert.match(relationError({ ...link, valuePath: 'value[?]' }), /JSON field/)
})
