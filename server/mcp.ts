import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
import type { Request, Response } from 'express';
import { z } from 'zod';
import pkg from '../package.json' with { type: 'json' };
import { ApiError, type ShareStore } from './store.ts';

// Only immutable, credential-free validation configuration is reused.
const inputSchema = z.strictObject({});
const jsonSchemaValidator = new AjvJsonSchemaValidator();

// No shared transport or session id. The current bearer is checked on every HTTP
// request and again when a tool reads the store, including after revocation.
export async function handleMcp(req: Request, res: Response, store: ShareStore, token: string) {
  const scope = store.scope(token);
  if (Array.isArray(req.body)) throw new ApiError(400, 'batch_not_supported');
  const server = new McpServer(
    { name: 'show-ai-my-location', version: pkg.version },
    { jsonSchemaValidator },
  );
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  function register(recent: boolean) {
    server.registerTool(
      recent ? 'get_recent_locations' : 'get_latest_location',
      {
        description:
          (recent
            ? 'Read up to five authorized samples, newest first. '
            : 'Read the latest authorized location sample. ') +
          'Coordinates are WGS84. Check ageSeconds, sampledAt and accuracyMeters before use. ' +
          'An old sample is not a live fix. If stale or missing, ask the user to refresh.',
        inputSchema,
        annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      },
      () => {
        const data = store.read(token, recent);
        return {
          content: [{ type: 'text', text: JSON.stringify(data) }],
          structuredContent: data,
        };
      },
    );
  }
  register(false);
  if (scope === 'recent') register(true);
  res.once('close', () => void server.close());
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
