// ContractMind MCP servers over Streamable HTTP (stateless).
// vercel.json rewrites /api/mcp/<server> to /api/mcp?server=<server>.
// The handler is bundled from mcp/src/http.ts by `pnpm build:mcp` into api/_mcp.mjs.

// @ts-ignore: generated bundle, typed in mcp/src/http.ts
import { handleMcpRequest } from "./_mcp.mjs";

export const config = { maxDuration: 60 };

const serverOf = (request: Request) => new URL(request.url).searchParams.get("server") || "";

export async function POST(request: Request): Promise<Response> {
  return handleMcpRequest(request, serverOf(request));
}

// Stateless servers have no SSE stream to open and no session to end.
export async function GET(): Promise<Response> {
  return new Response(JSON.stringify({ error: "Use POST (MCP Streamable HTTP, stateless)." }), { status: 405, headers: { "Content-Type": "application/json", Allow: "POST" } });
}
export const DELETE = GET;
