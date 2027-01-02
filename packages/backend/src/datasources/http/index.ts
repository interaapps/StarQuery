import {
  endpointGroup,
  httpDefinition,
  parseHttpConfig,
  httpInputs,
  type HttpConfig,
} from '../../../../types/http.mts'
import type { DataSourceModule } from '../shared/module.ts'

export class HttpConfigError extends Error {}

export const httpDataSourceModule = {
  definition: httpDefinition,
  secretFields: ['credential'],
  normalizeConfig(config) {
    try {
      const parsed = parseHttpConfig(config)
      if (Buffer.byteLength(JSON.stringify(parsed)) > 8 * 1024 * 1024)
        throw new Error('HTTP configuration exceeds 8 MiB.')
      return parsed
    } catch (error) {
      throw new HttpConfigError((error as Error).message)
    }
  },
  createResourceAdapter(raw) {
    const config = raw as HttpConfig
    // Browsing is metadata-only, even for GET operations.
    return {
      async connect() {},
      async close() {},
      async list(path, options) {
        const matches = config.endpoints.filter(
          (ep) =>
            (!path || ep.id === path) &&
            [ep.name, ep.method, ep.path, ep.id, endpointGroup(ep)]
              .join(' ')
              .toLowerCase()
              .includes(options?.search?.toLowerCase() ?? ''),
        )
        const items = matches.slice(0, options?.limit).map((ep) => ({
          id: ep.id,
          name: ep.method + ' · ' + ep.name,
          kind: 'item' as const,
          path: ep.id,
          description: ep.description,
          metadata: {
            endpointName: ep.name,
            group: endpointGroup(ep),
            method: ep.method,
            pathTemplate: ep.path,
            variables: httpInputs(config, ep)
              .map((v) => v.name)
              .join(', '),
          },
        }))
        return {
          path,
          items,
          page: { returned: items.length, hasMore: items.length < matches.length },
        }
      },
    }
  },
} satisfies DataSourceModule
