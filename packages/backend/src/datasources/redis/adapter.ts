import { createRequire } from "node:module";
import type { RedisClientType } from "redis";
import type * as RedisNamespace from "redis";
import type { ResourceBrowserItem, ResourceBrowserListing } from "../types.ts";
import type {
  ResourceDataSourceAdapter,
  ResourceDeleteResult,
  ResourceListOptions,
} from "../shared-resource/types.ts";
import type { ResolvedNetworkTransport, TlsConfig } from "../shared/transport.ts";
import { createNodeTlsOptions, isTlsEnabled } from "../shared/transport.ts";

type RedisConfig = {
  host: string;
  port: number;
  username?: string;
  password?: string;
  database?: number;
  tls?: TlsConfig;
  transport?: ResolvedNetworkTransport;
};

type RedisModule = typeof RedisNamespace;

export class RedisResourceAdapter implements ResourceDataSourceAdapter {
  private static readonly require = createRequire(import.meta.url);
  private client!: RedisClientType;

  constructor(private readonly config: RedisConfig) {}

  private loadRedisModule() {
    return RedisResourceAdapter.require("redis") as RedisModule;
  }

  async connect() {
    const { createClient } = this.loadRedisModule();
    const transport = this.config.transport;
    const socketHost = transport?.connectHost ?? this.config.host;
    const socketPort = transport?.connectPort ?? this.config.port;
    const tlsOptions = createNodeTlsOptions(this.config.tls, transport?.serverHost ?? this.config.host);
    this.client = createClient({
      socket: isTlsEnabled(this.config.tls)
        ? {
            host: socketHost,
            port: socketPort,
            tls: true,
            ...tlsOptions,
          }
        : {
            host: socketHost,
            port: socketPort,
          },
      username: this.config.username,
      password: this.config.password,
      database: this.config.database,
    });

    await this.client.connect();
  }

  async close() {
    await this.client?.quit();
  }

  async executeCommand(args: string[]) {
    if (!args.length) {
      throw new Error("A Redis command is required.");
    }

    return this.client.sendCommand(args);
  }

  async list(path: string, options?: ResourceListOptions): Promise<ResourceBrowserListing> {
    const normalizedPath = path.trim().replace(/^\/+|\/+$/g, "");
    if (!normalizedPath) {
      return this.listKeys(options);
    }

    return this.getKey(normalizedPath);
  }

  async deletePaths(paths: string[]): Promise<ResourceDeleteResult> {
    const keys = Array.from(new Set(paths.map((path) => path.trim()).filter(Boolean)));
    if (!keys.length) {
      return {
        deletedPaths: [],
        deletedCount: 0,
      };
    }

    await this.client.del(keys);

    return {
      deletedPaths: keys,
      deletedCount: keys.length,
    };
  }

  private async listKeys(options?: ResourceListOptions): Promise<ResourceBrowserListing> {
    const limit = Math.min(500, Math.max(options?.limit ?? 200, 1));
    const keys: string[] = [];
    let cursor = options?.cursor ?? "0";
    const matchPattern = options?.search?.trim() ? `*${options.search.trim()}*` : "*";

    let scans = 0;
    while (keys.length < limit && scans++ < 20) {
      const result = await this.client.scan(cursor, {
        MATCH: matchPattern,
        COUNT: Math.min(limit, 500),
      });
      cursor = result.cursor;
      for (const key of result.keys) if (!keys.includes(key)) keys.push(key);

      if (cursor === "0") {
        break;
      }
    }

    // SCAN COUNT is a hint. Keep the entire last batch so a cursor cannot skip keys.
    const items: ResourceBrowserItem[] = [];
    for (let offset = 0; offset < keys.length; offset += 64) {
      const batch = await Promise.all(
        keys.slice(offset, offset + 64).map(async (key) => {
          const [keyType, ttl, bytes] = await Promise.all([
            this.client.type(key),
            this.client.pTTL(key).catch(() => null),
            this.client.sendCommand(["MEMORY", "USAGE", key, "SAMPLES", "5"]).catch(() => null),
          ]);
          if (keyType === "none") return;
          return {
            id: key,
            name: key,
            kind: "item" as const,
            path: key,
            description: keyType,
            metadata: { ttlMs: ttl, bytes: typeof bytes === "number" ? bytes : null },
          };
        }),
      );
      for (const item of batch) if (item) items.push(item);
    }

    return {
      path: "",
      items,
      preview: {
        type: "text",
        title: `Redis • DB ${this.config.database ?? 0}`,
        text: `${items.length} key(s) loaded`,
      },
      details: {
        name: `DB ${this.config.database ?? 0}`,
        kind: "container",
        path: "",
        metadata: {
          database: this.config.database ?? 0,
        },
      },
      page: {
        returned: items.length,
        hasMore: cursor !== "0",
        nextCursor: cursor !== "0" ? cursor : null,
      },
    };
  }

  private async getKey(key: string): Promise<ResourceBrowserListing> {
    const keyType = await this.client.type(key);
    let preview: ResourceBrowserListing["preview"] = null;
    let details: ResourceBrowserListing["details"] = {
      name: key,
      kind: "item",
      path: key,
      metadata: {
        type: keyType,
      },
    };

    if (keyType === "string") {
      const stringValue = await this.client.get(key);
      preview = {
        type: "text",
        title: `String • ${key}`,
        text: typeof stringValue === "string" ? stringValue : String(stringValue ?? ""),
      };
    } else if (keyType === "hash") {
      preview = {
        type: "json",
        title: `Hash • ${key}`,
        value: await this.client.hGetAll(key),
      };
    } else if (keyType === "list") {
      preview = {
        type: "json",
        title: `List • ${key}`,
        value: await this.client.lRange(key, 0, 99),
      };
    } else if (keyType === "set") {
      preview = {
        type: "json",
        title: `Set • ${key}`,
        value: await this.client.sMembers(key),
      };
    } else if (keyType === "zset") {
      preview = {
        type: "json",
        title: `Sorted Set • ${key}`,
        value: await this.client.zRangeWithScores(key, 0, 99),
      };
    } else {
      preview = {
        type: "text",
        title: `Key • ${key}`,
        text: `Type ${keyType} is not previewed yet.`,
      };
    }

    const ttlMs = await this.client.pTTL(key).catch(() => null);
    details = {
      ...details,
      metadata: {
        ...details.metadata,
        ttlMs,
        ttlSeconds: ttlMs === null || ttlMs < 0 ? ttlMs : Math.round(ttlMs / 1000),
      },
    };

    return {
      path: key,
      items: [],
      preview,
      details,
    };
  }
}
