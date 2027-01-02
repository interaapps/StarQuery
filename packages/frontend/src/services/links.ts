import { z } from 'zod'
const id = z
  .string()
  .min(1)
  .max(512)
  .refine((s) => !/[\u0000-\u001f/\\]/.test(s) && s !== '.' && s !== '..')
const target = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('table'),
    project: id,
    source: id,
    name: id,
    keys: z
      .array(z.tuple([id, z.union([z.string().max(4096), z.number(), z.boolean()])]))
      .min(1)
      .max(32)
      .optional(),
  }),
  z.strictObject({
    kind: z.literal('resource'),
    project: id,
    source: id,
    name: z.string().max(4096),
  }),
  z.strictObject({ kind: z.literal('interface'), project: id, name: id }),
  z.strictObject({ kind: z.literal('workflow'), project: id, name: id }),
])
export type LinkTarget = z.infer<typeof target>
export function createLink(input: LinkTarget) {
  const data = target.parse(input)
  const url = new URL('starquery://open/' + data.kind)
  url.searchParams.set('project', data.project)
  if ('source' in data) url.searchParams.set('source', data.source)
  url.searchParams.set('name', data.name)
  if (data.kind === 'table' && data.keys) url.searchParams.set('keys', JSON.stringify(data.keys))
  if (url.href.length > 8192) throw new Error('This link is too long.')
  return url.href
}
export function parseLink(text: string) {
  if (text.length > 8192) throw new Error('Link too long.')
  const url = new URL(text)
  if (
    url.protocol !== 'starquery:' ||
    url.host !== 'open' ||
    url.username ||
    url.password ||
    url.hash
  )
    throw new Error('Invalid StarQuery link.')
  const params: Record<string, unknown> = { kind: url.pathname.slice(1) }
  for (const [k, v] of url.searchParams) {
    if (k in params) throw new Error('Invalid parameter.')
    params[k] = k === 'keys' ? JSON.parse(v) : v
  }
  return target.parse(params)
}
