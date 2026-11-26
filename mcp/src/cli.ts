// stdio entry point, for Claude Desktop, Claude Code, Cursor and the MCP Inspector:
//   node mcp/dist/cli.mjs <repository | playbook | gold | milestones>
// The repository is read from public/repository next to this package (override with
// CONTRACTMIND_REPOSITORY_DIR). GEMINI_API_KEY enables the tools that need Gemini.

import path from "node:path";
import { fileURLToPath } from "node:url";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { SERVERS, isServerName } from "./servers/index";
import { contextFrom, fsSource } from "./shared";

const name = process.argv[2] ?? "repository";
if (!isServerName(name)) {
  console.error(`Unknown server "${name}". Use one of: ${Object.keys(SERVERS).join(", ")}`);
  process.exit(1);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const repoDir = process.env.CONTRACTMIND_REPOSITORY_DIR || path.resolve(here, "../../public/repository");
const server = SERVERS[name].create(contextFrom(fsSource(repoDir), true));
await server.connect(new StdioServerTransport());
// stdout is the protocol channel; diagnostics go to stderr.
console.error(`contractmind-${name} MCP server running on stdio (repository: ${repoDir})`);
