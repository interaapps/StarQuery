import { isLocal, writes } from '../../../../types/flow-blocks.mts'
import { resourceStep, stepTarget } from './resource-step.ts'
import { createBackendClient } from '@/services/backend-api'
import { sourceContext } from '@/services/workspace-actions'
import { confirmProduction } from '@/services/production'
import type { DataSourceRecord } from '@/types/workspace'
import type { SQLExecutionResult } from '@/types/sql'
import type { Bindings } from '../../../../types/sql.mts'
import {
  batchLimit,
  executeFlow,
  type Step,
  type Plan,
  type Progress,
  type Output,
} from '../../../../types/workflows.mts'
import { uid } from '../interfaces/model'

async function request(
  step: Step,
  source: DataSourceRecord,
  parameters: Bindings,
  signal: AbortSignal,
): Promise<Output> {
  const ctx = sourceContext(source)
  if (!ctx) throw new Error('The active workspace changed.')
  const client = createBackendClient(ctx.serverUrl)
  const url = '/api/projects/' + ctx.projectId + '/sources/' + source.id
  const options = { signal, timeout: 90000 }
  if (step.kind === 'sql') {
    const queryId = uid()
    const cancel = () => {
      void client.post(url + '/query/cancel', { queryId }).catch(() => {})
    }
    signal.addEventListener('abort', cancel, { once: true })
    try {
      const { data } = await client.post<{ results: SQLExecutionResult[] }>(
        url + '/query',
        { queryId, query: step.query, parameters, pageSize: batchLimit },
        options,
      )
      let affected: number | undefined
      for (const r of data.results) {
        if (r.type === 'SELECT' && r.pageId)
          void client.post(url + '/query/page', { pageId: r.pageId, release: true }).catch(() => {})
        if (r.type === 'RESULT' && r.result.affectedRows != null)
          affected = (affected ?? 0) + r.result.affectedRows
      }
      if (data.results.some((r) => r.type === 'error' || r.type === 'close'))
        throw new Error('SQL execution failed.')
      const last = data.results[data.results.length - 1]
      if (last?.type === 'SELECT')
        return { affected, rows: last.rows, truncated: (last.total ?? 0) > last.rows.length }
      return { affected, rows: [] }
    } finally {
      signal.removeEventListener('abort', cancel)
    }
  }
  if (step.kind === 'table') {
    const { data } = await client.get<{ rows: Output['rows']; total: number }>(
      url + '/tables/' + encodeURIComponent(step.query) + '/rows',
      { ...options, params: { page: 1, pageSize: batchLimit } },
    )
    return { rows: data.rows, truncated: data.total > data.rows.length }
  }
  return resourceStep(client, url, source.type, step, parameters, options)
}

export async function runSteps(
  plan: Plan,
  values: Bindings,
  resolve: (s: Step) => DataSourceRecord,
  progress: (p: Progress) => void,
  signal: AbortSignal,
  approval: 'review' | 'full' = 'review',
) {
  // Check every source and obtain production approval before the first write.
  for (const s of plan.workflow.steps) {
    signal.throwIfAborted()
    if (isLocal(s.kind)) continue
    const source = resolve(s)
    const ctx = sourceContext(source)
    if (!ctx) throw new Error('The active workspace changed.')
    if (
      approval === 'review' &&
      writes(s.kind) &&
      !(await confirmProduction(
        ctx,
        'Run ' + s.name + (s.each ? ' up to ' + batchLimit + ' times' : '') + '?',
        [stepTarget(s, [source]), s.payload].filter(Boolean).join('\n'),
      ))
    )
      throw new Error('Production execution declined.')
  }
  return executeFlow(
    plan,
    values,
    (step, parameters) => request(step, resolve(step), parameters, signal),
    progress,
    signal,
  )
}
