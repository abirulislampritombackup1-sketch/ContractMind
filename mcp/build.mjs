// Bundles the MCP servers with esbuild (the web app's src/ modules use extensionless
// imports, which Node cannot load directly):
//   mcp/dist/cli.mjs  - stdio servers (node mcp/dist/cli.mjs repository)
//   api/_mcp.mjs      - Streamable HTTP handler imported by api/mcp.ts on Vercel
//                       (files starting with "_" in api/ are not deployed as routes)

import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const common = {
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  legalComments: "none",
  logLevel: "warning",
  // Some dependencies are CommonJS and call require(); give the ESM bundle one.
  banner: { js: "import { createRequire as __cmCreateRequire } from 'node:module'; const require = __cmCreateRequire(import.meta.url);" },
};

await build({ ...common, entryPoints: [path.join(root, "mcp/src/cli.ts")], outfile: path.join(root, "mcp/dist/cli.mjs") });
await build({ ...common, entryPoints: [path.join(root, "mcp/src/http.ts")], outfile: path.join(root, "api/_mcp.mjs"), minify: true });
console.log("Built mcp/dist/cli.mjs and api/_mcp.mjs");
