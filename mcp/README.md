# ContractMind MCP servers

Four [Model Context Protocol](https://modelcontextprotocol.io) servers expose ContractMind's contract intelligence to any MCP client, including Claude Desktop, Claude Code, Cursor and the MCP Inspector. They **reuse the web app's own modules** from `src/` rather than copies, so the MCP tools and the website give the same answers:

| Server | Tools | Reuses (from `src/`) | Needs Gemini |
| --- | --- | --- | --- |
| `contractmind-repository` | `search_contracts`, `get_contract`, `corpus_stats`; resource `contract://{id}` | `repository/query.ts` (NL query parser, filters, BM25, ranking), `repository/corpus.ts` (int8 vector cosine) | Optional: semantic ranking of the query |
| `contractmind-playbook` | `list_playbooks`, `get_playbook`, `score_contract` | `data/playbooks.ts`, `utils/scoring.ts` (score computed in code), `utils/playbookStore.ts` (custom playbook JSON) | Yes, for `score_contract` |
| `contractmind-gold` | `list_gold_clauses`, `compare_to_gold`, `missing_protections` | `data/goldStandards.ts`, `rag/goldMatch.ts` (gold matching + EU/UK jurisdiction rule), `rag/chunker.ts` (heading-aware chunks) | Yes (embeddings) |
| `contractmind-milestones` | `parse_trigger`, `resolve_milestones`, `milestones_to_ics`, `milestones_to_csv` | `utils/milestoneCalendar.ts` | No |

The data is the same 650-contract repository the Library uses: CUAD v1 and MAUD, by The Atticus Project, CC BY 4.0.

## Build

```bash
pnpm install
pnpm build:mcp        # → mcp/dist/cli.mjs (stdio) and api/_mcp.mjs (HTTP, used by Vercel)
```

`pnpm build` runs this too. The servers are bundled with esbuild, because the web app's modules use extensionless imports that Node can't load directly.

## Transports

### stdio (local clients)

```bash
node mcp/dist/cli.mjs repository      # or: playbook | gold | milestones
```

The repository is read from `public/repository/`; set `CONTRACTMIND_REPOSITORY_DIR` to read it from somewhere else. Set `GEMINI_API_KEY` in the server's environment to enable the Gemini tools. The key stays in the server process and is never sent to the client.

**Claude Desktop** (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "contractmind-repository": { "command": "node", "args": ["C:/path/to/ContractMind/mcp/dist/cli.mjs", "repository"] },
    "contractmind-milestones": { "command": "node", "args": ["C:/path/to/ContractMind/mcp/dist/cli.mjs", "milestones"] },
    "contractmind-playbook": {
      "command": "node",
      "args": ["C:/path/to/ContractMind/mcp/dist/cli.mjs", "playbook"],
      "env": { "GEMINI_API_KEY": "<your key>" }
    },
    "contractmind-gold": {
      "command": "node",
      "args": ["C:/path/to/ContractMind/mcp/dist/cli.mjs", "gold"],
      "env": { "GEMINI_API_KEY": "<your key>" }
    }
  }
}
```

**Claude Code:**

```bash
claude mcp add contractmind-repository -- node mcp/dist/cli.mjs repository
claude mcp add contractmind-playbook -e GEMINI_API_KEY=<your key> -- node mcp/dist/cli.mjs playbook
```

**MCP Inspector:**

```bash
pnpm mcp:inspect repository
```

### Streamable HTTP (deployed on Vercel)

```
POST https://<your-site>/api/mcp/repository
POST https://<your-site>/api/mcp/milestones
POST https://<your-site>/api/mcp/playbook     (Authorization: Bearer <MCP_TOKEN>)
POST https://<your-site>/api/mcp/gold         (Authorization: Bearer <MCP_TOKEN>)
```

- **Stateless:** a fresh server per request, JSON responses, no session id. This fits serverless functions. GET and DELETE return 405.
- `api/mcp.ts` imports the bundled handler `api/_mcp.mjs`. Files in `api/` starting with `_` are not deployed as routes. `vercel.json` rewrites `/api/mcp/<server>` to `/api/mcp?server=<server>`.
- The HTTP servers read the repository from the deployed site's own static files (`/repository/*`).

## Permissions and safety

- **Every tool is read-only** (`readOnlyHint: true`). No tool writes files, changes data or calls a URL the client supplies.
- **Gemini quota is protected.** Over HTTP, `playbook` and `gold` need `Authorization: Bearer <MCP_TOKEN>`, and so does semantic ranking in `repository` (without the token, the repository server falls back to keyword ranking). If `MCP_TOKEN` is not set in Vercel, these stay off. The token is compared in constant time.
- **Secrets stay server-side.** `GEMINI_API_KEY` and `MCP_TOKEN` are environment variables and are never returned to clients.
- **Inputs are checked.** Inputs are validated with zod. Contract ids must match `CUAD-0001`-style ids, so `../` paths can't be read. Server names are allow-listed. Contract text for scoring is capped at 160k characters, and contracts for `missing_protections` at 300 sections.
- **Results are evidence, not legal advice.** `score_contract` reports whether each quoted passage was found verbatim in the text (`quoteFoundInText`). Gold similarity results are labelled as candidates to confirm.

Vercel environment variables for HTTP: `GEMINI_API_KEY` (already used by `/api/gemini`) and `MCP_TOKEN` (any long random string).

## Example

Ask Claude Desktop, with `contractmind-repository` connected:

> Which contracts have a liability cap below $1M under New York law?

Claude calls `search_contracts`. The question is parsed into the filters "Liability cap ≤ $1M" and "Governing law: New York", and the tool returns CUAD-0240 ($25,000), CUAD-0028 ($100,000), CUAD-0430 ($100,000) and CUAD-0429 ($800,000). Then `get_contract` reads any of them in full.

Questions that return results with the shipped data include:
- "uncapped liability under Delaware law" (12 contracts)
- "merger agreements with a termination fee"
- "exclusive distribution of medical devices"

Only 17 contracts state a dollar liability cap, and none of them is under Delaware law.

## Tests

`mcp/src/servers.test.ts` runs as part of `pnpm test`. A real MCP client talks to each server over an in-memory transport, and to the HTTP handler with raw JSON-RPC. Gemini is faked, so the tests are deterministic and use no quota. The tests cover:
- the tool lists and read-only annotations
- the exact filter results on the real corpus
- that bad ids are rejected
- that the score is computed in code (all Fail = 100, all Pass = 0)
- the clear error when Gemini is unavailable
- the milestone dates and the .ics output
- the token gate, unknown servers and non-POST requests
