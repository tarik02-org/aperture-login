import * as McpProtocol from 'effect/ai/McpProtocol';
import * as McpServer from 'effect/ai/McpServer';
import * as HttpRouter from 'effect/http/HttpRouter';
import * as HttpServerResponse from 'effect/http/HttpServerResponse';
import * as Layer from 'effect/Layer';
import type * as Redacted from 'effect/Redacted';

import { BearerAuth } from './bearer.ts';
import { AutofillTools, AutofillToolsLive } from './tools.ts';

const instructions = [
  'Fills logins into Aperture browser sessions without revealing them.',
  'Call list_logins with the page URL to see which logins fit, then autofill; fill_one_time_code when the site asks for a code.',
  'Requests outside the configured sessions, sites, or policy are refused; do not retry them with other arguments.',
].join(' ');

const info = (version: string) => ({
  name: 'aperture-login',
  version,
  instructions,
  // On 2026-07-28 a confirmation takes two calls (input_required); on the older, stateful
  // revisions it is asked over the open connection.
  protocols: [
    McpProtocol.v2026_07_28,
    McpProtocol.v2025_11_25,
    McpProtocol.v2025_06_18,
    McpProtocol.v2025_03_26,
  ] as const,
  registrations: McpServer.toolkit(AutofillTools).pipe(Layer.provide(AutofillToolsLive)),
});

/** The MCP server over stdio: stdout carries the protocol, so everything else goes to stderr. */
export const McpStdioLive = (version: string) => McpServer.layerStdio(info(version));

export interface HttpOptions {
  readonly tokens: ReadonlyArray<Redacted.Redacted>;
  /** Browser origins allowed to call; requests from any other origin are refused. */
  readonly allowedOrigins: ReadonlyArray<string>;
}

/**
 * The MCP server's routes for Streamable HTTP: `/mcp` behind a bearer token, and `/healthz`
 * for probes. `HttpRouter.serve` with a server layer puts them on a port.
 */
export const McpHttpRoutes = (version: string, options: HttpOptions) =>
  Layer.mergeAll(
    McpServer.layerHttp({
      ...info(version),
      path: '/mcp',
      allowedOrigins: options.allowedOrigins,
      allowSessionTermination: true,
    }),
    HttpRouter.add('GET', '/healthz', HttpServerResponse.text('ok')),
    BearerAuth(options.tokens),
  );
