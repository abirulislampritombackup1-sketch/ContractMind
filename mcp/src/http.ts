// Streamable HTTP entry point (stateless: a fresh server per request), used by api/mcp.ts.
//
//   POST /api/mcp/<server>        JSON-RPC over Streamable HTTP
//
// Servers that spend Gemini quota (playbook, gold) and semantic ranking in repository need
// "Authorization: Bearer <MCP_TOKEN>". Without MCP_TOKEN set, those tools are disabled over HTTP.

import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { SERVERS, isServerName } from "./servers/index";
import { contextFrom, httpSource } from "./shared";

const jsonError = (status: number, message: string) =>
  new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }), { status, headers: { "Content-Type": "application/json" } });

/** Constant-time string comparison, so the token cannot be guessed byte by byte from timings. */
function sameToken(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function authorised(request: Request, token = process.env.MCP_TOKEN): boolean {
  if (!token) return false;
  const header = request.headers.get("authorization") || "";
  const m = header.match(/^Bearer\s+(.+)$/i);
  return !!m && sameToken(m[1].trim(), token);
}

export async function handleMcpRequest(
  request: Request,
  serverName: string,
  opts: { origin?: string; fetchImpl?: typeof fetch; token?: string } = {}
): Promise<Response> {
  if (!isServerName(serverName)) return jsonError(404, `Unknown MCP server "${serverName}". Use one of: ${Object.keys(SERVERS).join(", ")}`);
  if (request.method !== "POST") return jsonError(405, "This stateless MCP endpoint accepts POST only.");

  const spec = SERVERS[serverName];
  const allowGemini = authorised(request, opts.token ?? process.env.MCP_TOKEN);
  if (spec.usesGemini && !allowGemini) {
    return jsonError(401, `contractmind-${serverName} uses Gemini quota: send "Authorization: Bearer <MCP_TOKEN>".`);
  }

  const origin = opts.origin ?? new URL(request.url).origin;
  const server = spec.create(contextFrom(httpSource(origin, opts.fetchImpl), allowGemini, opts.fetchImpl));
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    // Stateless: nothing to keep between requests.
    void server.close();
  }
}
