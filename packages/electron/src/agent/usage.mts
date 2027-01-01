import { z } from 'zod'
import type { TokenUsage, UsageLimit } from '../../../types/agent.mts'

const windowSchema = z.object({
  usedPercent: z.number().min(0),
  windowDurationMins: z.int().positive().nullish(),
  resetsAt: z.int().positive().nullish(),
})
const snapshot = z.object({
  limitId: z.string().nullish(),
  primary: z.unknown().optional(),
  secondary: z.unknown().optional(),
})
// Sparse notifications may contain just one of the rolling windows.
export function readLimits(input: unknown): UsageLimit[] {
  const parsed = snapshot.safeParse(input)
  if (!parsed.success) return []
  const data = parsed.data
  const limits: UsageLimit[] = []
  for (const key of ['primary', 'secondary'] as const) {
    const window = windowSchema.safeParse(data[key])
    if (!window.success) continue
    const { usedPercent, windowDurationMins, resetsAt } = window.data
    limits.push({
      id: (data.limitId ?? 'codex') + '-' + key,
      usedPercent,
      minutes: windowDurationMins ?? undefined,
      reset: resetsAt ? resetsAt * 1000 : undefined,
    })
  }
  return limits
}
const usage = z.object({
  total: z.object({
    totalTokens: z.int().nonnegative(),
    inputTokens: z.int().nonnegative(),
    outputTokens: z.int().nonnegative(),
  }),
  last: z.object({ totalTokens: z.int().nonnegative() }),
  modelContextWindow: z.int().positive().nullish(),
})
export function readTokens(input: unknown): TokenUsage | undefined {
  const parsed = usage.safeParse(input)
  if (!parsed.success) return
  const { total, last, modelContextWindow } = parsed.data
  return {
    total: total.totalTokens,
    input: total.inputTokens,
    output: total.outputTokens,
    last: last.totalTokens,
    context: modelContextWindow ?? undefined,
  }
}
