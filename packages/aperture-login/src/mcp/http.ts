import { createServer } from 'node:http';

import * as NodeHttpServer from '@effect/platform-node/NodeHttpServer';
import * as HttpRouter from 'effect/http/HttpRouter';
import * as Layer from 'effect/Layer';

import type { ListenAddress } from './listen.ts';
import { McpHttpRoutes } from './server.ts';
import type { HttpOptions } from './server.ts';

/** Serves the MCP routes on `address`; Node's HTTP server is the one platform piece here. */
export const McpHttpLive = (version: string, address: ListenAddress, options: HttpOptions) =>
  HttpRouter.serve(McpHttpRoutes(version, options)).pipe(
    Layer.provide(NodeHttpServer.layer(createServer, { host: address.host, port: address.port })),
  );
