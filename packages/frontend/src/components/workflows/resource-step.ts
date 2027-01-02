import type { DataSourceRecord } from '../../types/workspace.ts'
import type { HttpConfig } from '../../../../types/http.mts'
import type { AxiosInstance } from 'axios'
import type { Bindings } from '../../../../types/sql.mts'
import {
  batchLimit,
  renderBody,
  renderValue,
  type Step,
  type Output,
} from '../../../../types/workflows.mts'
import type {
  DataSourceResourceListing,
  MongoDbQueryResult,
  ElasticsearchSearchResult,
} from '../../types/datasources.ts'

export function stepTarget(step: Step, sources: DataSourceRecord[]) {
  if (step.kind === 'redisSet')
    return step.query + (step.ttlSeconds ? ' · TTL ' + step.ttlSeconds + ' s' : ' · Persistent')
  if (step.kind !== 'httpRead' && step.kind !== 'httpWrite') return step.query
  const config = sources.find((s) => s.id === step.source && s.type === 'http')?.config as
    | HttpConfig
    | undefined
  const ep = config?.endpoints.find((e) => e.id === step.query)
  return config && ep ? ep.method + ' ' + config.baseUrl + ep.path : step.query
}

export async function resourceStep(
  client: AxiosInstance,
  url: string,
  type: string,
  step: Step,
  params: Bindings,
  options: { signal: AbortSignal; timeout: number },
): Promise<Output> {
  const k = step.kind
  const path = String(renderValue(step.query, params) ?? '').trim()
  if (!path && !['resource', 'objectList'].includes(k))
    throw new Error('Empty target in ' + step.name + '.')
  const payload = () => renderBody(step, params)
  const text = () => String(renderValue(step.payload ?? '', params) ?? '')
  if (k === 'httpRead' || k === 'httpWrite') {
    const { data } = await client.post(
      url + '/http/request',
      {
        endpointId: path,
        variables: payload(),
        write: k === 'httpWrite',
        limit: batchLimit,
      },
      options,
    )
    return { rows: data.rows, truncated: data.total > data.rows.length }
  }
  if (k === 'redisGet' || k === 'redisSet') {
    const quote = (v: string) => {
      if (!v) throw new Error('Redis keys and values cannot be empty.')
      return '"' + v.replace(/["\\]/g, '\\$&') + '"'
    }
    const command =
      k === 'redisGet'
        ? 'GET ' + quote(path)
        : 'SET ' +
          quote(path) +
          ' ' +
          quote(text()) +
          (step.ttlSeconds ? ' EX ' + step.ttlSeconds : '')
    const { data } = await client.post(url + '/redis/query', { command }, options)
    return { rows: [{ key: path, value: data.reply }], affected: k === 'redisSet' ? 1 : undefined }
  }
  if (k === 'objectVersions') {
    const { data } = await client.post(url + '/resources/versions', { path }, options)
    return { rows: data.versions, truncated: data.truncated }
  }
  if (k === 'objectPut') {
    const body = new Blob([text()], { type: 'text/plain;charset=utf-8' })
    await client.put(url + '/resources/object', body, {
      ...options,
      params: { path },
      headers: { 'Content-Type': body.type },
    })
    return { rows: [{ path, size: body.size }], affected: 1 }
  }
  if (k === 'convexAction' || k === 'convexMutation' || k === 'convexQuery') {
    const functionType = k.slice(6).toLowerCase()
    const { data } = await client.post(
      url + '/convex/query',
      { path, functionType, args: payload() },
      options,
    )
    const result = Array.isArray(data.value) ? data.value : [data.value]
    return {
      rows: result.map((v: unknown) =>
        v && typeof v === 'object' && !Array.isArray(v) ? v : { value: v },
      ),
    }
  }
  if (type === 'mongodb' && (k !== 'resource' || path.includes('/'))) {
    const [database, collection, ...extra] = path.split('/')
    if (!database || !collection || extra.length) throw new Error('Use database/collection.')
    if (k === 'mongoInsert') {
      const { data } = await client.post(
        url + '/mongodb/document',
        { database, collection, document: payload() },
        options,
      )
      return { rows: [data.document.document], affected: 1 }
    }
    const { data } = await client.post<MongoDbQueryResult>(
      url + '/mongodb/query',
      { database, collection, filter: payload(), limit: batchLimit },
      options,
    )
    return {
      rows: data.documents.map((d) => d.document),
      truncated: data.total > data.documents.length,
    }
  }
  if (type === 'elasticsearch' && path) {
    if (k === 'elasticIndex') {
      await client.post(
        url + '/elasticsearch/save',
        { index: path, inserted: [payload()] },
        options,
      )
      return { rows: [], affected: 1 }
    }
    const { data } = await client.post<ElasticsearchSearchResult>(
      url + '/elasticsearch/search',
      { index: path, body: payload(), size: batchLimit, trackTotalHits: true },
      options,
    )
    return {
      rows: data.hits.map((h) => ({ ...h.source, _id: h.id })),
      truncated: (data.total ?? 0) > data.hits.length,
    }
  }
  const { data } = await client.get<DataSourceResourceListing>(url + '/resources', {
    ...options,
    params: { path, limit: batchLimit },
  })
  const preview = data.preview
  const rows =
    k !== 'objectList' && preview?.type === 'table'
      ? preview.rows
      : k !== 'objectList' && preview && !data.items.length
        ? [
            {
              path: data.path,
              value:
                preview.type === 'text'
                  ? preview.text
                  : preview.type === 'json'
                    ? preview.value
                    : preview.rows,
            },
          ]
        : data.items.map((i) => ({ ...i.metadata, name: i.name, path: i.path, kind: i.kind }))
  return { rows, truncated: data.page?.hasMore }
}
