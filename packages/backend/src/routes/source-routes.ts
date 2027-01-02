import { registerHealthRoute } from "./sources/health.ts";
import { registerHttpSourceRoutes } from "../datasources/http/routes.ts";
import type { Express } from "express";
import type { AppContext } from "../app-context.ts";
import { registerElasticsearchSourceRoutes } from "../datasources/elasticsearch/routes.ts";
import { registerMongoDbSourceRoutes } from "../datasources/mongodb/routes.ts";
import { registerRedisSourceRoutes } from "../datasources/redis/routes.ts";
import { registerObjectStorageSourceRoutes } from "../datasources/shared-object-storage/routes.ts";
import { registerResourceSourceRoutes } from "../datasources/shared-resource/routes.ts";
import { registerSqlSourceRoutes } from "../datasources/shared-sql/routes.ts";
import { registerSourceCrudRoutes } from "./sources/crud-routes.ts";

export function registerSourceRoutes(app: Express, context: AppContext) {
  registerSourceCrudRoutes(app, context);
  registerHealthRoute(app, context);
  registerHttpSourceRoutes(app, context);
  registerSqlSourceRoutes(app, context);
  registerElasticsearchSourceRoutes(app, context);
  registerMongoDbSourceRoutes(app, context);
  registerRedisSourceRoutes(app, context);
  registerObjectStorageSourceRoutes(app, context);
  registerResourceSourceRoutes(app, context);
}
