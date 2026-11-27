# ContractMind: final-round implementation guide (step by step)

This turns [FINAL_ROUND_PRD.md](FINAL_ROUND_PRD.md) into work you can do in order.

**How to use it**
- Do the steps top to bottom. Each step lists the files, the code to write, how to test it, when it is done, and which **form fields** to update afterwards.
- Make one commit per step, so a failing step is easy to revert.
- After every step, run:

```powershell
pnpm test
```

```powershell
pnpm build
```

- Tick a form box only after its step's **Done when** check passes on the live site.

**Points tracker**

| Step | Phase | Points | Status |
| --- | --- | --- | --- |
| 0.1–0.3 | P0 form text + semantic index | ~38 | ☐ |
| 1.1–1.8 | P1 MCP servers | ~34 | ✅ built (4 servers, stdio + HTTP, 20 tests) |
| 2.1–2.7 | P2 Ollama private mode + tunnel | ~27 | ✅ built and verified locally (qwen3:8b + nomic-embed-text, CUAD eval F1 79.1%); tunnel script ready, live tunnel run is on demo day |
| 3.1–3.4 | P3 Contextual retrieval | 8 | ☐ |
| 4.1–4.5 | P4 Neo4j knowledge graph + Graph RAG | 10 | ☐ |
| 5.1–5.4 | P5 Charts, dashboard, streaming | ~12 | ☐ |
| 6.1–6.4 | P6 n8n, webhook, scheduling | ~9 | ☐ |
| 7.1–7.3 | P7 Frameworks + AI-DLC | ~8 | ☐ |
| 8.1–8.5 | P8 Lakehouse, data source, Figma, links | ~8 | ☐ |

---

## Step 0: Setup (once)

```powershell
git checkout -b final-round
```

```powershell
pnpm install
```

- Make sure `.env` contains `GEMINI_API_KEY=...`. It is git-ignored, so never commit it.
- Create the folders you'll need later:

```powershell
New-Item -ItemType Directory -Force mcp, automation/n8n, scripts/graph, data/lakehouse, docs/specs
```

---

# P0: Paperwork and the semantic index (~38 pts, half a day)

### 0.1 Fill the form fields
- Paste the texts from **§3 of the PRD** into the form.
- Before pasting each one, open the code or screen it names and confirm it is true.
- Tick these storage targets: **IndexedDB**, **localStorage**, **Static CDN (Vercel)**.
- Add **BM25** and **cosine similarity** to the ML methods.
- **Fields:** Orchestration ×2, Acquisition details, Parsers used, Advanced parsing, Privacy ×2, AI/ML details, Non-AI analytics, Embeddings/model serving, Webhooks & exports, Open-source data stack, Other data stack notes, Storage targets, ML methods.

### 0.2 Build and ship the Library semantic index
1. Set the key and run the embedding script:

```powershell
$env:GEMINI_API_KEY="<your key>"; node scripts/repository/embed-corpus.mjs
```

2. Check that `public/repository/vectors.bin` and `public/repository/vectors.json` exist.
3. Commit them (they are data files, not secrets):

```powershell
git add public/repository/vectors.bin public/repository/vectors.json; git commit -m "Ship the Library semantic index"
```

- **Done when:** in `pnpm dev`, the Library no longer shows "Keyword search (semantic index not built yet)", and "contracts that can be terminated for convenience" returns ranked results.

### 0.3 Update the README
- In the Library section, replace "Until step 2 is run…" with "The semantic index is built (256-d, int8)."
- **Commit:** `P0: form texts verified, semantic index shipped`

---

# P1: ContractMind MCP servers (~34 pts, 1.5 days)

**What we're building:** five small MCP servers that wrap logic we already have. There are two transports: **stdio** for Claude Desktop, Claude Code and Cursor, and **Streamable HTTP** on Vercel.

**Rule: import only *pure* modules from `src/`.** These are safe, because they make no browser calls and don't use `import.meta.env` in a way that breaks:
- `src/repository/query.ts` (`parseQueryRules`, `matches`, `Bm25`, `rank`, `describeFilters`)
- `src/utils/scoring.ts` (`buildScoring`, `scoreOf`, `categoriesFrom`)
- `src/utils/milestoneCalendar.ts` (`resolveMilestoneDates`, `toIcs`, `toCsv`, `parseRelativeTrigger`)
- `src/rag/retriever.ts` (`cosine`)
- `src/data/playbooks.ts` (`DEFAULT_PLAYBOOKS`)
- `src/data/goldStandards.ts` (`GOLD_STANDARD_CLAUSES`)

**Don't import** `src/services/gemini.ts` or `src/rag/embedder.ts`, because they call the browser proxy `/api/gemini`. The MCP server calls Gemini directly with `process.env.GEMINI_API_KEY`.

### 1.1 Package setup
Create `mcp/package.json`:

```json
{
  "name": "contractmind-mcp",
  "version": "0.1.0",
  "type": "module",
  "bin": { "contractmind-mcp": "dist/cli.js" },
  "scripts": { "build": "tsc -p .", "start": "node dist/cli.js", "inspect": "npx @modelcontextprotocol/inspector node dist/cli.js repository" },
  "dependencies": { "@modelcontextprotocol/sdk": "^1", "zod": "^3" },
  "devDependencies": { "typescript": "~5.6.2", "@types/node": "^22" }
}
```

- Create `mcp/tsconfig.json` with `module: NodeNext`, `outDir: dist`, `rootDir: ..` and `include: ["src", "../src/repository/query.ts", "../src/utils", "../src/data", "../src/rag/retriever.ts", "../src/types.ts"]`.
- Add `"mcp"` to `pnpm-workspace.yaml` packages.

### 1.2 Shared helpers: `mcp/src/shared.ts`
- `loadCorpus()`: reads `public/repository/corpus.json` (resolved from the repo root) and caches it.
- `loadText(id)`: gunzips `public/repository/texts/<id>.txt.gz` with `node:zlib`.
- `loadVectors()`: reads `vectors.bin` / `vectors.json`, using the same int8 layout as `src/repository/corpus.ts`.
- `gemini(body, model)`: `fetch("https://generativelanguage.googleapis.com/v1beta/models/<model>:generateContent")` with the `x-goog-api-key` header from `process.env.GEMINI_API_KEY`. If the key is missing, throw a clear error.
- `embedQuery(text)`: `batchEmbedContents` with `gemini-embedding-001`, `outputDimensionality` equal to the dim in `vectors.json`, and `taskType: "RETRIEVAL_QUERY"`.

### 1.3 The five servers (`mcp/src/servers/*.ts`)
Each file exports `create(): McpServer`.

| Server | Tools (zod input → output) | Reuses |
| --- | --- | --- |
| `repository.ts` | `search_contracts({query, limit?})` → ranked list with id, title, law, cap, score<br>`get_contract({id, maxChars?})` → metadata + text<br>`corpus_stats()` → counts by dataset, law, type<br>**Resource** `contract://{id}` | `parseQueryRules`, `matches`, `Bm25`, `rank`, `cosine` |
| `playbook.ts` | `list_playbooks()`, `get_playbook({id})`<br>`score_contract({text, playbookId})`: asks Gemini for rule assessments (same JSON shape the Risk Auditor returns), then `buildScoring` + `scoreOf` | `DEFAULT_PLAYBOOKS`, `scoring.ts` |
| `gold.ts` | `list_gold_clauses({category?})`<br>`compare_to_gold({clauseText, topK?})`: embeds the clause and the gold texts, ranks with `cosine`<br>`missing_protections({text, jurisdiction?})` | `GOLD_STANDARD_CLAUSES`, `cosine` |
| `milestones.ts` | `resolve_milestones({milestones[], effectiveDate?})` → dated list<br>`to_ics({milestones[], title})` → ICS text<br>`parse_trigger({text})` | `milestoneCalendar.ts` |
| `graph.ts` *(add in step 4.4)* | `related_contracts({party?, clauseType?, law?})`, `cypher_readonly({query})` | Neo4j driver |

Tool skeleton:

```ts
// mcp/src/servers/repository.ts
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { parseQueryRules, matches, Bm25, rank } from "../../../src/repository/query.js";
import { loadCorpus, loadText } from "../shared.js";

export function create() {
  const s = new McpServer({ name: "contractmind-repository", version: "0.1.0" });
  s.tool("search_contracts", "Search 650 CUAD + MAUD contracts in plain language",
    { query: z.string(), limit: z.number().int().min(1).max(50).default(10) },
    async ({ query, limit }) => {
      const corpus = await loadCorpus();
      const parsed = parseQueryRules(query);
      const pool = corpus.contracts.filter((c) => matches(c, parsed.filters));
      const bm25 = new Bm25(pool.map((c) => `${c.title} ${c.summary}`)); // match the constructor in query.ts
      const top = rank(pool, parsed, bm25).slice(0, limit);
      return { content: [{ type: "text", text: JSON.stringify(top.map((r) => ({ id: r.c.id, title: r.c.title, law: r.c.governingLaw, cap: r.c.cap, score: r.score })), null, 2) }] };
    });
  s.resource("contract", new ResourceTemplate("contract://{id}", { list: undefined }),
    async (uri, { id }) => ({ contents: [{ uri: uri.href, text: await loadText(String(id)) }] }));
  return s;
}
```

> Check the `Bm25` constructor and the `rank` signature in `src/repository/query.ts` before you copy this. Match how `src/repository/search.ts` calls them.

### 1.4 stdio entry: `mcp/src/cli.ts`

```ts
#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
const name = process.argv[2] ?? "repository"; // repository | playbook | gold | milestones | graph
const mod = await import(`./servers/${name}.js`);
await mod.create().connect(new StdioServerTransport());
```

### 1.5 Streamable HTTP on Vercel: `api/mcp/[server].ts`
- Use `StreamableHTTPServerTransport` from the SDK in stateless mode (`sessionIdGenerator: undefined`). Create a new server for each request.
- Allow-list the server names, as `api/gemini.ts` does for paths. Reject anything else with 404.
- **Auth:** require an `Authorization: Bearer <MCP_TOKEN>` header (a Vercel env var) on `playbook` and `gold`, because those spend Gemini quota. `repository` and `milestones` can be public.
- Add to `vercel.json` (`functions`): `"api/mcp/[server].ts": { "maxDuration": 60, "includeFiles": "public/repository/**" }`.

### 1.6 Tests: `mcp/src/servers/*.test.ts`
- Call each tool handler directly with fixtures. Assert the output shape, and that `search_contracts("liability cap below $1M Delaware")` only returns Delaware contracts with `cap.amountUSD < 1e6`.
- Add the mcp tests to the root `vitest` config (or run `pnpm -C mcp test`).

### 1.7 Connect real clients
- **Claude Desktop:** edit `claude_desktop_config.json`:

```json
{ "mcpServers": {
  "contractmind-repository": { "command": "node", "args": ["<repo>/mcp/dist/cli.js", "repository"] },
  "contractmind-playbook":   { "command": "node", "args": ["<repo>/mcp/dist/cli.js", "playbook"], "env": { "GEMINI_API_KEY": "<key>" } }
}}
```

- **Claude Code:** add a project `.mcp.json` with the same entries, but get the key from your environment and never commit it.
- **MCP Inspector:**

```powershell
pnpm -C mcp build; pnpm -C mcp inspect
```

- **HTTP:** in Claude Desktop, add a custom connector pointing at `https://<site>/api/mcp/repository`.

### 1.8 Document it in `mcp/README.md`
- List every tool and its permissions (read-only, or uses Gemini quota).
- Include the transports, the client configs, the token setup, and a screenshot of Claude answering through the server.
- Add one line to the main README.
- **Done when:** the Inspector lists every tool on all 4 servers, and Claude Desktop answers "contracts with a liability cap under $1M under Delaware law" with contract ids from `search_contracts`.
- **Fields:**
  - MCP servers we built: 4 now, 5 after step 4.4.
  - MCP transports: stdio, Streamable HTTP.
  - MCP clients/hosts: Claude Desktop, Claude Code, MCP Inspector.
  - MCP reuse notes: "the servers import the same pure modules as the web app".
  - MCP for data access.
  - Build provenance: MCP servers list, MCP tools exposed, MCP permissions.
  - Other links: `mcp/README.md`.
- **MCP servers *used*:** only list servers you actually used while building, for example GitHub, Vercel, Figma, Playwright or Context7 in Claude Code. Keep their names in `.mcp.json` as evidence.
- **Commit:** `P1: ContractMind MCP servers (stdio + Streamable HTTP)`

---

# P2: Private mode with local LLMs (~27 pts, 1.5 days)

**Design:** every Gemini call goes through one function, `callGeminiNow` in `src/services/gemini.ts` (the `fetch(...)` at about line 132). Add an **adapter** there. In Private mode it translates the Gemini request body into an Ollama request and returns a `Response` **shaped like Gemini's** (`candidates[0].content.parts[0].text`, `usageMetadata`). Nothing downstream has to change.

### 2.1 Install and pull the models (on the demo laptop)

```powershell
winget install Ollama.Ollama
```

```powershell
ollama pull qwen3:8b; ollama pull deepseek-r1:8b; ollama pull qwen2.5vl:7b; ollama pull nomic-embed-text
```

- Allow the site's origin to call Ollama, then restart Ollama:

```powershell
[Environment]::SetEnvironmentVariable("OLLAMA_ORIGINS", "http://localhost:5173,https://<your-site>", "User")
```

### 2.2 Adapter: new file `src/services/localLLM.ts`
- `export const isPrivate = () => localStorage.getItem("cm.provider") === "ollama"`
- `export const OLLAMA_URL = localStorage.getItem("cm.ollamaUrl") || "http://localhost:11434"`
- `toOllama(body)`:
  - `contents[].parts[].text` → `messages`
  - `systemInstruction` → a system message
  - `inlineData` images → `images: [base64]`
  - `generationConfig.responseSchema` → `format: <json schema>`
  - `temperature` → `options.temperature`
- `ollamaGenerate(body, role)`:
  1. Pick the model by `role`: `qwen3:8b` by default, `deepseek-r1:8b` for Opposing Counsel, `qwen2.5vl:7b` when the body has images.
  2. POST `/api/chat` with `stream: false`.
  3. Return `new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: msg.content }] } }], usageMetadata: { promptTokenCount: prompt_eval_count, candidatesTokenCount: eval_count } }))`.
- `ollamaEmbed(texts)`: POST `/api/embed` with `{ model: "nomic-embed-text", input: texts }`, and return the result in Gemini's `batchEmbedContents` shape (`embeddings: [{ values }]`).

### 2.3 Wire it in
- In `callGeminiNow`: `if (isPrivate()) return { res: await ollamaGenerate(payload, opts.role), model: "ollama:" + name }`. Add `role?: string` to `CallOptions`, and pass it from each agent in `runContractIntelligence`.
- Do the same at the embeddings call site (see `EmbedDeps` in `src/rag/embedder.ts`).
  - **Vector cache key:** include the provider and model, because `nomic-embed-text` vectors (768-d) are not compatible with Gemini vectors. Without this, old cached vectors give wrong results.
- **Library in Private mode:** the corpus vectors are Gemini vectors, so turn semantic ranking off and use BM25 + filters. Show "Private mode: keyword ranking".
- **Saved demo runs:** skip replay in Private mode.

### 2.4 UI
- Add a header toggle **Cloud / Private**, next to `GeminiStatusPill`, and an Ollama URL field.
- On switching to Private, call `GET /api/tags`. If Ollama is unreachable, show "Start Ollama" and stay on Cloud.
- Badge every result with the model that produced it. The Overview already shows the model per agent.
- Add EN and BN strings to `src/i18n/translations.ts`.

### 2.5 Tests: `src/services/localLLM.test.ts`
- `toOllama` maps the schema, system prompt and images correctly.
- The adapter response parses with the same code that reads Gemini's responses.
- The cache key differs between providers.

### 2.6 Evaluate the local models
- Add `--provider ollama --model <name>` to `scripts/eval/cuad-eval.mjs`, using the same `/api/chat` mapping.
- Run it for each model:

```powershell
node scripts/eval/cuad-eval.mjs --provider ollama --model qwen3:8b
```

- Add the rows to the README accuracy table and the How it works page.
- **Hardware notes:** write down the GPU/CPU, RAM/VRAM, quantisation (Ollama's default Q4_K_M), tokens/sec (`eval_count / eval_duration`), context size (`num_ctx`), and the analysis time for one sample.

### 2.7 Tunnel, so the deployed site can reach the laptop

```powershell
winget install Cloudflare.cloudflared
```

```powershell
cloudflared tunnel --url http://localhost:11434
```

- Paste the `https://….trycloudflare.com` URL into the Ollama URL field. Add that origin to `OLLAMA_ORIGINS`.
- **Security:** a quick tunnel is public. Use it only during the demo and stop it afterwards. For longer use, put Cloudflare Access (a token) in front of it.
- **Done when:** with Wi-Fi off and `pnpm dev`, a sample is fully analysed in Private mode. And with the tunnel on, the live site analyses through the laptop.
- **Fields:**
  - Local LLM runtimes: Ollama, plus LM Studio if you test its OpenAI-compatible endpoint.
  - Ollama bonus.
  - Local models: qwen3:8b, deepseek-r1:8b, qwen2.5vl:7b, nomic-embed-text.
  - Hardware/quantisation notes.
  - Tunneling usage notes.
  - Privacy (add "Private mode").
- **Commit:** `P2: Private mode on local Ollama models`

---

# P3: Contextual retrieval, Anthropic-style (8 pts, half a day)

### 3.1 Config
In `src/rag/config.ts`, add:

```ts
contextual: env.VITE_RAG_CONTEXTUAL !== "false",
contextBatch: num(env.VITE_RAG_CONTEXT_BATCH, 20),
```

### 3.2 New file `src/rag/contextualize.ts`
- `contextualize(chunks, fullText, generate)`:
  1. Group the chunks in batches of `contextBatch`.
  2. For each batch, make one lite-model call (`callGemini(..., { lite: true })`) containing the document (truncated to about 30k chars, or the summary from `summarize.ts` for long docs) and the numbered chunks. Ask for JSON `[{ i, context }]`, 1–2 sentences each, saying where the chunk sits and what it is about.
  3. Return `chunk.contextualText = context + "\n\n" + chunk.text`.
- Cache by `sha256(chunk.text)` in IndexedDB (reuse `createStore`).

### 3.3 Use it
- In `indexDocument` (`src/rag/index.ts`), embed `contextualText` instead of `text`.
- Use `contextualText` for any keyword scoring too.
- Keep sending the **original** `text` to the agents, so their quotes stay verbatim.
- Add `chunk.contextualText` to the `Chunk` type as optional.
- In `scripts/repository/embed-corpus.mjs`, add `--contextual` to do the same for each contract summary offline.

### 3.4 Measure
- Add a retrieval check to `cuad-eval.mjs`: for each labelled clause, is a chunk containing the gold span in the top K? Run it with `VITE_RAG_CONTEXTUAL=false` and with it on.
- Put both hit rates in the README and the How it works page.
- **Tests:** `contextualize.test.ts` (prefix applied, cache hit skips the call, failure falls back to plain text).
- **Done when:** the eval shows the before/after numbers.
- **Fields:** Contextual RAG bonus, Combo bonus (Contextual + Variable chunking), RAG architecture details.
- **Commit:** `P3: contextual retrieval`

---

# P4: Contract knowledge graph and Graph RAG (10 pts, 1.5 days)

### 4.1 Neo4j
- Create a free **Neo4j AuraDB** instance. Put `NEO4J_URI`, `NEO4J_USER` and `NEO4J_PASSWORD` in `.env` and in Vercel. Never commit them.
- Add the driver:

```powershell
pnpm add neo4j-driver
```

### 4.2 Loader: `scripts/graph/load-neo4j.mjs`
- Read `public/repository/corpus.json`. `MERGE` the nodes and edges in batches of 500 with `UNWIND`.
  - **Nodes:** `(:Contract {id,title,type,dataset,date,capUSD})`, `(:Party {name})` (normalised: trim, upper-case, strip Inc./LLC/Ltd.), `(:Jurisdiction {name})`, `(:ClauseType {key})` (from `flags`, keys from `CLAUSE_KEYS`), `(:GoldClause {id,category,title})`
  - **Edges:** `(Party)-[:PARTY_TO]->(Contract)`, `(Contract)-[:GOVERNED_BY]->(Jurisdiction)`, `(Contract)-[:HAS_CLAUSE]->(ClauseType)`, `(ClauseType)-[:BENCHMARKED_BY]->(GoldClause)`
- Create constraints first, e.g. `CREATE CONSTRAINT IF NOT EXISTS FOR (c:Contract) REQUIRE c.id IS UNIQUE`.

### 4.3 Server endpoint: `api/graph.ts`
- Accepts `{ kind, params }` with `kind` from an allow-list. **No raw Cypher from the browser.**
  - `sameParty`: other contracts of the same counterparty
  - `lawClauseGap`: contracts under a given law that have clause A but not clause B
  - `neighbourhood`: a contract, its parties, law and clause types, for the graph view
- Run each kind as a fixed, parameterised read query with a 10 s timeout and `LIMIT 50`.

### 4.4 Graph RAG in the Library
- In `src/repository/search.ts`, detect relationship questions ("same party", "also signed", "contracts like X with/without Y") with a regex in the rule parser, plus a `relationship` field in the AI parse.
- Call `/api/graph`, then merge the returned ids into the ranking (with a boost) and add the graph paths to the `answerQuestion` context, so the answer can cite them ("CUAD-0012 → PARTY_TO → Acme ← PARTY_TO ← CUAD-0450").
- Add `mcp/src/servers/graph.ts` (`related_contracts`, and `cypher_readonly`, which rejects any query containing `CREATE|MERGE|DELETE|SET|REMOVE|DROP|CALL`). That makes the 5th MCP server.

### 4.5 Graph view
- Add the force-graph library:

```powershell
pnpm add react-force-graph-2d
```

- New `src/components/ContractGraph.tsx`, opened from each Library card with "Show connections". It uses the `neighbourhood` query and colours nodes by label.
- **Tests:** the rule parser detects relationship questions, and `cypher_readonly` rejects write queries.
- **Done when:** "other contracts signed by the same party as CUAD-0012" answers with graph-cited ids, and the graph view renders.
- **Fields:** Graph DB used (Neo4j), Graph RAG bonus, Storage targets (+Neo4j), Visualization tools (react-force-graph), MCP servers built (5).
- **Commit:** `P4: Neo4j contract graph + Graph RAG`

---

# P5: Charts, dashboard and streaming (~12 pts, 1 day)

### 5.1 Recharts
- Install it:

```powershell
pnpm add recharts
```

- In `AnalysisOverview.tsx`, add a bar chart of risk by category (from `categoriesFrom(scoring)`).
- In `PlaybookScorecard.tsx`, add a horizontal bar of points lost per rule.

### 5.2 Library dashboard tab: new `src/components/RepositoryDashboard.tsx`
- Show the counts by dataset, governing law (top 10), contract type and clause-flag frequency, plus a cap amount histogram for the 17 dollar caps.
- Everything is computed in the browser from `corpus.json`. Add the tab in `RepositorySearch.tsx`.

### 5.3 Mermaid on How it works
- Install it:

```powershell
pnpm add mermaid
```

- Render the pipeline diagram from the README in `HowItWorks.tsx`. Lazy-import Mermaid so the main bundle doesn't grow.

### 5.4 Streaming answers
1. In `api/gemini.ts`, extend `ALLOWED_PATH` to `(generateContent|streamGenerateContent|batchEmbedContents)`.
2. Forward the `?alt=sse` query: read it from the `path` param, or add `alt` to the rewrite in `vercel.json`. The proxy already passes `upstream.body` through, so SSE streams as-is.
3. Mirror this in the Vite proxy (it already forwards every path).
4. New `streamGemini(body, onDelta)` in `src/services/gemini.ts`. It uses the same slot queue and model chain, POSTs to `:streamGenerateContent?alt=sse`, reads `res.body.getReader()`, splits on `\n\n`, parses each `data:` line, and calls `onDelta(text)`.
5. In Private mode, use Ollama `/api/chat` with `stream: true` (NDJSON lines).
6. Use it in `askContractChat` (`CounselChat.tsx` appends the deltas) and in the Library summary.
- **Tests:** an SSE parser test with a split chunk boundary.
- **Done when:** chat text appears word by word on the live site, and the Library has a Dashboard tab.
- **Fields:**
  - Visualization tools: Recharts, Mermaid, react-force-graph.
  - Visualization details.
  - Dashboards & reports.
  - Streaming ×2: "Gemini `streamGenerateContent` over SSE through the Vercel proxy; Ollama NDJSON streaming in Private mode".
- **Commit:** `P5: charts, Library dashboard, streamed answers`

---

# P6: n8n, webhook and scheduling (~9 pts, 1 day)

### 6.1 Headless review endpoint: `api/review.ts`
- POST `{ text, playbookId }` with `Authorization: Bearer <REVIEW_TOKEN>`.
- It reuses the P1 playbook logic (move `score_contract` into a shared module both can import), then returns `{ score, riskLevel, topFindings[5], categories }`.
- Limit the body to 200k chars.

### 6.2 Run n8n
Either run it self-hosted:

```powershell
docker run -it --rm -p 5678:5678 -v n8n_data:/home/node/.n8n n8nio/n8n
```

Or use n8n Cloud's free trial.

### 6.3 Workflows (export each as JSON into `automation/n8n/`)
1. **Inbox contract review:**
   1. Google Drive Trigger (new file in "Contracts to review")
   2. Extract from File (PDF → text)
   3. HTTP Request → `api/review`
   4. IF score ≥ 60 → Slack/Gmail "High risk: <title> scored <score>" with the top findings; else a short "OK" message.
2. **Weekly corpus refresh (scheduling):**
   1. Schedule Trigger (Mon 03:00)
   2. Execute Command `node scripts/repository/fetch-edgar.mjs …`, or trigger a GitHub Actions `workflow_dispatch` that runs fetch → build-corpus → embed and opens a PR.
3. **Webhook intake:** a Webhook node receives the app's outbound webhook (6.4) and appends the result to Google Sheets as a review log.
- Never put credentials inside the exported JSON. Use n8n credentials.

### 6.4 Outbound webhook in the app
- In settings, add a "Send report to webhook" URL (stored in `localStorage`) and a toggle.
- When an analysis finishes, POST `{ contractTitle, score, riskLevel, playbook, findings, generatedAt }`. Show success or failure in a toast. Never send the contract text unless the user ticks "include text".
- **Done when:** a PDF dropped into the Drive folder produces a Slack/email message, and finishing an analysis adds a Sheets row.
- **Fields:** Workflow automation tools (n8n, GitHub Actions), n8n bonus, Workflow automation notes, Scheduling/triggers, Webhooks & exports (+webhook), Other links (the workflow JSON).
- **Commit:** `P6: n8n workflows, review API, outbound webhook`

---

# P7: Frameworks and process (~8 pts, 1 day)

### 7.1 Agentic frameworks (list only what you adopt)
- **MCP TypeScript SDK:** already done in P1.
- **Vercel AI SDK:** move the provider layer from P2 behind it:

```powershell
pnpm add ai @ai-sdk/google ollama-ai-provider
```

  Gemini and Ollama then share `generateObject` / `streamText`. Do it in `localLLM.ts` first. Keep the existing retry and model chain logic around it.
- **LangGraph.js (optional):** model the Risk Auditor → Opposing Counsel → Dealmaker → `ensureRationales` hand-off as a `StateGraph`, with a conditional edge ("rationales incomplete → retry once"). Keep the parallel agents as they are.

### 7.2 AI-DLC
- Follow a named spec-driven method for the final round, e.g. GitHub Spec Kit (`specify init`).
- Keep `docs/specs/<feature>/spec.md`, `plan.md` and `tasks.md` for each phase above, and reference them in the commits.

### 7.3 Frontend AI / visual builders
- If you use Figma Make, Google Stitch or v0 for the final UI polish (step 8.3), list it and write 2 lines on what it produced.
- **Fields:** Agentic frameworks, AI-DLC frameworks, Frontend AI builders + notes.
- **Commit:** `P7: AI SDK provider layer (+ LangGraph pipeline)`

---

# P8: Data breadth, lakehouse, design, links (~8 pts, 1 day)

### 8.1 Lakehouse table
- New `scripts/lakehouse/export.py` (Python, using `pip install deltalake pandas pyarrow`). It flattens `corpus.json` (one row per contract, plus a `clauses` table of flags) and writes **Delta Lake** tables to `data/lakehouse/contracts/` and `data/lakehouse/clauses/`.
- In the Library dashboard, read a Parquet copy with **DuckDB-WASM** (`@duckdb/duckdb-wasm`, lazy-loaded) for an "Ask with SQL" box. Allow `SELECT` only.
- **Fields:** Lakehouse / Warehouse (Delta Lake + DuckDB), Storage targets (+Parquet/Delta).

### 8.2 Fifth data source type + fourth scraper
- `scripts/repository/fetch-openlegaldata.mjs` uses the Open Legal Data REST API (`de.openlegaldata.io/api/`). It pulls GDPR-related court decisions as JSON, so EU contracts can cite case law next to the GDPR gold clauses.
- `fetch-edgar.mjs --fts "limitation of liability"` adds the EDGAR full-text search API as a second EDGAR method.
- Respect rate limits and the User-Agent rules.
- **Fields:** Data source types (+REST API / case law), Advanced scrapers (4).

### 8.3 Figma
- Make a Figma file of the 5 main screens. Either push the running UI with the Figma MCP (`generate_figma_design` from the local dev server), or redesign with Figma Make.
- Make the link viewable by anyone with it.
- **Fields:** Figma / design link.

### 8.4 Other links (aim for 3)
- `mcp/README.md`, `automation/n8n/` and `docs/eval/` (or `docs/PITCH.md`), as GitHub URLs.

### 8.5 Final pass
- Update the README brief table, the How it works page and `docs/DEMO.md` with every new feature.
- Re-record the saved demo runs, because the pipeline changed in P2/P3:

```powershell
pnpm dev
```

  Then in the browser console, run `await window.__cmSaveDemoRun()` for each sample × playbook × language.
- On the live site: run one Cloud analysis, one Private analysis (through the tunnel), a Library graph question, a streamed chat answer, and a Claude Desktop MCP query.
- **Commit:** `P8: lakehouse, Open Legal Data, design + links`

---

## Team items (no code)
- **NRB member:** mark it only if it's true for a team member's profile or country.
- **Real-use check:** before submitting, go through every ticked box and make sure the README or the repo shows evidence for it.

## Submit checklist
- ☐ `pnpm test` and `pnpm build` pass
- ☐ Live site: Cloud analysis, Private analysis, Library (semantic + graph), streamed chat, dashboard
- ☐ MCP: Inspector screenshot + Claude Desktop answer in `mcp/README.md`
- ☐ n8n: workflow JSON committed, run screenshot
- ☐ No secrets in git:

```powershell
git log -p | Select-String -Pattern "AIza|NEO4J_PASSWORD=|Bearer [A-Za-z0-9]{20}"
```

- ☐ Every form field re-filled from the final README
