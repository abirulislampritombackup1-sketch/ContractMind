# ContractMind: final-round PRD (closing the scorecard gaps)

**Goal:** get the preliminary-round scorecard from its current total to as close to full marks as possible for the final round, **without claiming anything the repo doesn't actually do**. Judges can open the GitHub repo, so every box we tick must point to real code, a real file or a real run.

**Points currently missing: about 143**

| Section | Missing |
| --- | --- |
| Data stack | 50 |
| AI detail usage | 82 |
| Links | 3 |
| Build provenance | 7 |
| Team | 1 |

---

## 1. Why the points were lost (root causes)

Each missing item falls into one of four causes. The fix is different for each.

| Cause | What it means | Points | Fix |
| --- | --- | --- | --- |
| **A. Left blank or too short** | The work exists in the code, but the form field was empty or below the character threshold | ~38 | Paste the text in §3. No code needed. |
| **B. Feature not built** | The scorecard rewards a technology we don't use yet: MCP, local LLM / Ollama, Graph DB, Contextual RAG, n8n, streaming, charts, lakehouse | ~95 | Build it (§4, phases P1–P8) |
| **C. Built but not shipped** | The semantic index for the Library (`public/repository/vectors.bin`) was never generated, so the live Library runs keyword-only search | 0 pts directly, but it weakens the "vector DB" and RAG claims if a judge tries it | Run `scripts/repository/embed-corpus.mjs` (P0) |
| **D. Not a software problem** | Team makeup (NRB member), Figma link | 2 | Team or profile decision (§5) |

### 1.1 Item-by-item

`A` = fill the form · `B` = build · `D` = decision. "Lost" is the number of points missing on that line.

**Data stack**

| Item | Score | Lost | Cause | Notes |
| --- | --- | --- | --- | --- |
| Graph DB used | 0/5 | 5 | B | No graph store. → P4 |
| Lakehouse / Warehouse | 0/3 | 3 | B | → P8 |
| Advanced scrapers (cap 4) | 3/4 | 1 | B | Add a fourth real method: EDGAR full-text search API (`efts.sec.gov`) or a crawler for Open Legal Data → P8 |
| Advanced parsing (4 dimensions) | 2/4 | 2 | A | Parsers, formatters, cleaning and schema validation all exist. Only 2 are written up. |
| Data source types (cap 5) | 4/5 | 1 | B | Add Open Legal Data (EU case law/statutes) or a REST API source → P8 |
| Storage targets (cap 4) | 2/4 | 2 | A + B | We already use **IndexedDB, localStorage, the Vercel static CDN (gzip texts + vector files) and the Vercel serverless proxy**. Tick all of them. Neo4j (P4) and Parquet (P8) add more. |
| Visualization tools ×2 lines, details, dashboards | 0/3, 0/2, 0/1, 0/2 | 8 | B + A | Only custom CSS today. → P5 (Recharts, Mermaid, a graph view) |
| ML / analytics methods (cap 4) | 3/4 | 1 | A | Add **BM25** or **cosine-similarity ranking**, both already in `src/repository/search.ts` / `src/rag/goldIndex.ts` |
| Orchestration details, Orchestration | 0/2, 0/2 | 4 | A | The six-agent pipeline with hand-offs, a 2-call concurrency queue and a model chain fallback **is** orchestration. Write it up. |
| Streaming details, Streaming | 0/2, 0/2 | 4 | B | Nothing streams yet → P5 (`streamGenerateContent` SSE) |
| Privacy notes, Privacy & compliance | 1/3, 1/2 | 3 | A | Text was 37 chars. It needs at least 80 → §3 |
| Acquisition details | 0/2 | 2 | A | `build-corpus.mjs`, `fetch-edgar.mjs`, the CUAD/MAUD downloads |
| MCP servers for data access | 1/2 | 1 | A + B | 19/50 chars. → P1 gives a real one to describe. |
| Parsers used | 1/2 | 1 | A | 15/40 chars. List pdfjs-dist, mammoth, `pdfToMarkdown.ts`, Gemini vision. |
| AI / ML details | 0/2 | 2 | A | Embeddings, LLM judging, vision table reading, eval |
| Non-AI analytics | 0/2 | 2 | A | Scoring in code, BM25, rule-based query parser, keyword baseline (70.7% F1) |
| Scheduling / triggers | 0/1 | 1 | B | → P6 (n8n cron / GitHub Action to refresh the corpus) |
| Webhooks & exports | 0/1 | 1 | A + B | The exports exist (DOCX, PDF, ICS, CSV, JSON). → P6 adds an outbound webhook. |
| Embeddings / model serving | 0/2 | 2 | A | `gemini-embedding-001` at 768 dims, batched 100 per call, cached in IndexedDB |
| Open-source data stack | 2/3 | 1 | A | 32/60 chars |
| Other data stack notes | 0/1 | 1 | A | |
| Tunneling usage notes | 0/2 | 2 | A + B | → P2 (cloudflared/ngrok in front of Ollama) |

**AI detail usage**

| Item | Score | Lost | Cause | Notes |
| --- | --- | --- | --- | --- |
| Contextual RAG bonus + combo | 0/5, 0/3 | 8 | B | We have heading-aware variable chunking, but no Anthropic-style chunk context → P3 |
| Graph RAG / Knowledge graph | 0/5 | 5 | B | → P4 |
| Frontend AI / visual builders | 2/5 | 3 | B / D | List only tools actually used. Using Figma Make or Google Stitch for the final redesign adds 1–2 and also fills the Figma link. |
| Workflow automation tools, n8n bonus, notes | 1/4, 0/2, 0/2 | 7 | B | → P6 |
| Local LLM runtimes ×2 lines, Ollama bonus, local models ×2 lines, hardware notes | 0/3, 0/5, 0/2, 0/8, 0/5, 0/2 | 25 | B | → P2 |
| Agentic frameworks (cap 5) | 1/5 | 4 | B | → P7 (MCP SDK, Vercel AI SDK, LangGraph.js, Google ADK; only those actually adopted) |
| AI-DLC frameworks (cap 3) | 2/3 | 1 | A / B | `HACKATHON_PLAN.md` is spec-driven development. Name the method (e.g. GitHub Spec Kit) if we follow it for the final round. |
| MCP built ×3 lines, MCP used ×2 lines, transports, clients, reuse notes | 0/3, 0/10, 0/3, 0/5, 0/2, 0/2, 0/2 | 27 | B | → P1. **The single biggest gap.** |
| Frontend AI / visual builder notes | 0/2 | 2 | A | |

**Links, provenance, team**

| Item | Score | Lost | Cause | Notes |
| --- | --- | --- | --- | --- |
| Figma / design link | 0/1 | 1 | D | Make a Figma file of the main screens (P8) |
| Other links | 1/3 | 2 | A | Eval report, MCP server package/README, n8n workflow JSON, pitch doc |
| MCP usage disclosed, servers, tools, permissions | 0/2, 0/2, 0/2, 0/1 | 7 | A + B | Disclose the MCP servers used while building, plus our own server from P1 |
| ≥1 NRB member | 0/1 | 1 | D | Team decision. See §5. |

---

## 2. Priorities

Order is by **points per hour of work**. P0 is paperwork and can be done today.

| Phase | Work | Points | Effort |
| --- | --- | --- | --- |
| **P0** | Fill every field from §3; build and ship the semantic index | ~38 | 0.5 day |
| **P1** | ContractMind MCP servers (stdio + Streamable HTTP) | ~34 (incl. provenance) | 1.5 days |
| **P2** | Private mode: local LLMs through Ollama, plus a tunnel | ~27 | 1.5 days |
| **P3** | Contextual retrieval (Anthropic-style) | 8 | 0.5 day |
| **P4** | Contract knowledge graph (Neo4j) + Graph RAG | 10 | 1.5 days |
| **P5** | Charts, dashboard, streaming answers | ~12 | 1 day |
| **P6** | n8n workflows, outbound webhook, scheduled corpus refresh | ~9 | 1 day |
| **P7** | Agent framework adoption, AI-DLC, visual builders | ~8 | 1 day |
| **P8** | Lakehouse, extra data source and scraper, Figma, links | ~8 | 1 day |

---

## 3. P0: form text ready to paste (cause A)

Everything below describes code that already exists. Check each line against the live site before submitting.

**Orchestration (≥50 chars)**
> Six Gemini agents orchestrated in `runContractIntelligence` (src/services/gemini.ts). Risk Auditor hands its failed rules to Opposing Counsel, which hands one-sided clauses to the Commercial Dealmaker. Obligation Extractor, Table Vision and the Gold Standard Benchmark agent run in parallel. A queue caps concurrent model calls at 2. A model chain (Gemini 3.8 Flash → 3.5 Flash → 3.5 Flash Lite) retries 503s with backoff, honours Retry-After on 429s and skips a failing model for 2 minutes. If an agent fails, the next one still runs without the hand-off.

**Acquisition details**
> CUAD v1 (498 contracts with expert clause labels) and MAUD (152 merger agreements) were downloaded from The Atticus Project (CC BY 4.0). `scripts/repository/build-corpus.mjs` parses the label CSVs and text files, reads merger titles and parties from each preamble, extracts governing law, caps and notice periods with patterns, and writes `corpus.json` and gzip texts. `fetch-edgar.mjs` pulls material contracts (EX-10) from SEC EDGAR with a declared User-Agent and rate limiting.

**Parsers used (≥40)**
> pdfjs-dist (text with positions → Markdown headings, tables and page numbers in `src/rag/pdfToMarkdown.ts`), mammoth (DOCX → text), Gemini vision for scanned pages and payment tables, and a rule-based natural-language query parser.

**Advanced parsing: describe all 4 dimensions**
> Parsers: pdf.js layout to Markdown, mammoth, Gemini vision. Formatters: DOCX with tracked changes (docx), redlined PDF, ICS, UTF-8 CSV, JSON. Cleaning: header and footer removal, hyphenation repair, tolerant quote matching (`textMatch.ts`), table/milestone de-duplication. Validation: ajv against a JSON Schema draft 2020-12 (`obligations.v1.json`), with download blocked on errors.

**Privacy & compliance (≥80)**
> The Gemini API key stays server-side in a Vercel function that only allows two API paths. Contracts are parsed in the browser. Embeddings, cached analyses and playbooks are stored only in the user's IndexedDB/localStorage, with no server-side database or contract storage. GDPR processing and transfer clauses are required for EU/UK contracts. Datasets are CC BY 4.0 with attribution. *(After P2: Private mode runs everything on a local Ollama model, so the contract never leaves the machine.)*

**Visualization details / Dashboards & reports** *(fill after P5; this is what exists today)*
> Overview dashboard: risk score, scorecard by rule weight, per-agent model/time/tokens. Milestone timeline and month calendar. Full redlined document view. How it works page with accuracy results. Exports: risk report PDF, redlined DOCX and PDF.

**AI / ML details**
> LLM judging of every playbook rule with a verbatim quote. `gemini-embedding-001` (768-d) retrieval. Vision reading of table pages with nested phases. Embedding-similarity matching of 30 gold clauses. LLM translation of questions into filters. Evaluated against CUAD expert labels (`scripts/eval/cuad-eval.mjs`).

**Non-AI analytics**
> The 0–100 risk score is computed in code from rule weights and status factors. BM25 keyword ranking blended with cosine similarity. A rule-based query parser for cap, law, type and notice filters. Date arithmetic for milestones (business days, weeks, months). A keyword baseline reaches 70.7% F1 on 12 CUAD clause types.

**Embeddings / model serving**
> `gemini-embedding-001` at 768 dimensions, batched 100 chunks per request through the `/api/gemini` proxy (`batchEmbedContents`). Vectors are cached in IndexedDB per file hash. Query embeddings are cached. The corpus index is prebuilt offline (`embed-corpus.mjs` → `vectors.bin`) and served as a static file.

**Webhooks & exports**
> Word with tracked changes and comments, redlined PDF, risk report, obligations JSON (schema-validated), milestones as .ics (7-day reminder) and CSV, playbooks as JSON import/export. *(After P6: outbound webhook and n8n.)*

**Storage targets: tick** IndexedDB, browser localStorage, static object storage/CDN (Vercel), and *(after P4/P8)* Neo4j and Parquet.

**ML methods: add** BM25 and cosine similarity search.

**Open-source data stack (≥60)**
> pdfjs-dist, mammoth, ajv, docx, React, Vite, Vitest. Datasets: CUAD v1 and MAUD (CC BY 4.0).

**Other data stack notes**
> Gzip-compressed contract texts shipped as static assets. The vector index is a flat Float32 binary for zero-backend semantic search.

**Frontend AI builder notes, Workflow notes, Other links:** fill only with tools the team actually used.

### P0 build task: ship the semantic index
- Run `GEMINI_API_KEY=... node scripts/repository/embed-corpus.mjs` and commit `public/repository/vectors.bin` + `vectors.json`.
- **Done when:** the Library no longer shows "Keyword search (semantic index not built yet)".

---

## 4. Build phases (cause B)

### P1. ContractMind MCP servers (~34 pts)
Covers: MCP built (3 + 10), MCP transports (2), MCP clients (2), reuse notes (2), MCP for data access (+1), build provenance (7), and some "MCP used".

- **New package** `mcp/` using `@modelcontextprotocol/sdk` (TypeScript). It reuses the existing logic instead of duplicating it: `src/repository/query.ts` + `search.ts`, `src/rag/goldIndex.ts`, `src/utils/scoring.ts`, `src/utils/milestoneCalendar.ts`.
- **Separate, real servers** (the count is capped at 5, and each one must be useful on its own):
  1. `contractmind-repository`: `search_contracts(query, filters)`, `get_contract(id)`, `corpus_stats()`. Resource: `contract://{id}`.
  2. `contractmind-playbook`: `list_playbooks`, `score_contract(text, playbookId)` (scoring in code; judging via Gemini), `get_playbook`.
  3. `contractmind-gold`: `compare_to_gold(clauseText)`, `missing_protections(text, jurisdiction)`.
  4. `contractmind-milestones`: `extract_milestones(text)`, `to_ics(milestones)`.
  5. *(after P4)* `contractmind-graph`: `related_contracts(party|clause)` via Cypher.
- **Transports:** stdio (for Claude Desktop / Claude Code / Cursor) and Streamable HTTP, deployed as `api/mcp.ts` on Vercel.
- **Permissions:** read-only tools by default. `score_contract` needs the server's `GEMINI_API_KEY`. No file writes. Document this in `mcp/README.md`; it fills "MCP permissions".
- **Clients tested:** Claude Desktop, Claude Code, MCP Inspector. Add the config snippets to the README.
- **MCP servers used:** list only the ones genuinely used while building. Candidates to adopt for the final sprint: GitHub, Vercel, Figma, Playwright (end-to-end tests), Context7 (library docs). Each must appear in `.mcp.json` or the build notes.
- **Done when:** `npx @modelcontextprotocol/inspector` lists every tool, a Claude Desktop chat answers "contracts with a liability cap under $1M under Delaware law" through the repository server, and the HTTP endpoint answers on the live site.

### P2. Private mode with local LLMs (~27 pts)
Covers: local runtimes (3 + 5), Ollama bonus (2), local models (8 + 5), hardware notes (2), tunneling notes (2). This is also a strong legal pitch: "the contract never leaves your machine."

- **Provider switch** in `src/services/gemini.ts`: an `LLMProvider` interface with Gemini (current) and Ollama (`/api/chat` with `format: <json schema>`, `/api/embed`). A toggle in the header: **Cloud / Private**.
- **Runtimes:** Ollama (main). LM Studio or llama.cpp server through their OpenAI-compatible endpoint (same code path) is runtime #2.
- **Models** (2 pts each, max 4). Run and evaluate each one, and record the numbers:
  - Qwen3 8B: risk auditor and redlines
  - DeepSeek-R1 distill 8B: opposing counsel reasoning
  - Gemma 3 12B or Qwen2.5-VL 7B: table vision
  - `nomic-embed-text` or `bge-m3`: embeddings (local RAG)
- **Eval:** run `cuad-eval.mjs --provider ollama --model <m>` and add the rows to the Accuracy table.
- **Hardware notes:** write down the GPU/CPU, RAM, quantisation (Q4_K_M), tokens/sec and context size used.
- **Tunnel:** `cloudflared tunnel --url http://localhost:11434` (or ngrok) so the deployed site can reach a team laptop's Ollama during the demo. Set `OLLAMA_ORIGINS` to the site's origin and protect the tunnel with an access token. That is the tunneling note.
- **Done when:** with Wi-Fi off and the app on localhost, a sample contract is fully analysed in Private mode.

### P3. Contextual retrieval (8 pts)
Covers: Contextual RAG (5) and the combo bonus with the variable chunking we already have (3).

- In `src/rag/chunker.ts` / `embedder.ts`: for each chunk, ask the lite model for 1–2 sentences that place it in the whole contract ("This is section 6.2 of a SaaS MSA between X and Y, capping the Provider's liability…"). Prepend that text before embedding **and** before BM25 indexing.
- To keep the cost down, generate the contexts in batches of about 20 chunks per call, with the full document sent once. Cache by chunk hash in IndexedDB. Do it offline for the 650-contract corpus in `embed-corpus.mjs`.
- **Measure:** retrieval hit rate on the CUAD eval with and without contexts. Put both numbers in the README.
- **Done when:** a toggle `VITE_RAG_CONTEXTUAL` exists, tests cover it, and the eval shows the before/after.

### P4. Contract knowledge graph + Graph RAG (10 pts, plus visualization)
- **Neo4j AuraDB Free**, loaded by `scripts/graph/load-neo4j.mjs` from `corpus.json` and the CUAD labels.
  - Nodes: `Contract`, `Party`, `ClauseType`, `Jurisdiction`, `GoldClause`, `Obligation`.
  - Edges: `PARTY_TO`, `HAS_CLAUSE`, `GOVERNED_BY`, `DEVIATES_FROM`, `OBLIGATES`.
- **Graph RAG:** Library questions about relationships ("other contracts with the same counterparty", "Delaware contracts that have indemnity but no cap") go through Cypher first. The results are added to the retrieval context alongside vector hits. The query runs through a new server path `api/graph.ts`, so Neo4j credentials stay server-side.
- **Graph view** of a contract's neighbourhood with `react-force-graph` (this also counts as a visualization tool).
- **Done when:** the Library answers a relationship question and cites the graph path.

### P5. Charts, dashboard and streaming (~12 pts)
- **Recharts:** risk by category (bar), points lost by rule, and a Library dashboard showing the distribution of governing law, contract types and cap amounts across 650 contracts.
- **Mermaid** rendered in the How it works page (the agent pipeline diagram from the README).
- **react-force-graph** from P4. That makes 3 visualization tools.
- **Streaming:** allow `:streamGenerateContent` in `api/gemini.ts` (`ALLOWED_PATH`) and pass the SSE body straight through. Stream Counsel Chat answers and the Library summary token by token. Ollama streams natively.
- **Done when:** chat text appears word by word on the live site, and the Library has a Dashboard tab.

### P6. n8n, webhooks and scheduling (~9 pts)
- **Headless endpoint** `api/review.ts`: POST contract text + playbook id, returns score + top findings as JSON (reusing the MCP playbook logic from P1).
- **n8n workflows** (export the JSON to `automation/n8n/`):
  1. *Inbox review:* Gmail/Drive trigger on a new PDF → `api/review` → post a summary to Slack/email.
  2. *Weekly corpus refresh:* cron → run `fetch-edgar` → rebuild the index → commit. *(Scheduling / triggers.)*
- **Outbound webhook in the app:** in settings, "Send report to webhook URL" posts the analysis JSON when a review finishes.
- **Done when:** dropping a PDF in a watched Drive folder produces a Slack message with the score.

### P7. Frameworks and process (~8 pts)
- **Agentic frameworks:** count only what we actually adopt.
  - MCP SDK (from P1).
  - Vercel AI SDK, as the provider layer behind Gemini + Ollama (fits P2).
  - Optional: port the Risk Auditor → Opposing Counsel → Dealmaker hand-off to LangGraph.js (a state graph with conditional edges).
- **AI-DLC:** name the spec-driven method we follow for the final round (for example GitHub Spec Kit with `/specify` → `/plan` → `/tasks`) and keep the artifacts in `docs/specs/`.
- **Frontend AI builders:** if the final UI pass uses Figma Make / Google Stitch / v0, list it and link the design.

### P8. Data breadth, lakehouse, design and links (~8 pts)
- **Lakehouse/warehouse:** export `corpus.json` + the clause labels to Parquet with a **Delta Lake** table (`deltalake` Python or `delta-rs`) in `data/lakehouse/`. Query it in the Library dashboard with **DuckDB-WASM**.
- **5th data source type + 4th scraper:** Open Legal Data API (EU court decisions, JSON REST) to support the GDPR/EU jurisdiction gold clauses, plus EDGAR full-text search scraping.
- **Figma:** a file with the 5 main screens (Review, Overview, Redlines, Obligations, Library). The Figma MCP can push the current UI into Figma.
- **Other links (+2):** the MCP server README or npm package, the n8n workflow, the eval report (`docs/eval/`), the pitch (`docs/PITCH.md`).

---

## 5. Decisions only the team can make (cause D)

- **NRB member (1 pt):** the form detects it from a member's country (≠ Bangladesh) or a marker in the profile. Only mark it if a team member really is a non-resident Bangladeshi. Don't add a marker that isn't true.
- **Which tools were really used** for "frontend AI builders", "workflow tools" and "MCP servers used": the form must match reality.
- **Neo4j / Ollama hosting for the live demo:** a team laptop through a tunnel, or AuraDB Free plus a small VPS.

---

## 6. Rules for every phase

- Every ticked box links to a file, script or screen. Update the README "mapped to the brief" table and the How it works page as each phase lands.
- Keep the Gemini key server-side. New endpoints (`api/review`, `api/graph`, `api/mcp`) follow the same allow-list pattern as `api/gemini.ts`.
- Add Vitest tests for new pure logic: provider switch, contextual chunk prefixing, graph query builder, webhook payload.
- Re-record the saved demo runs (`window.__cmSaveDemoRun()`) after P2/P3 change the pipeline.
