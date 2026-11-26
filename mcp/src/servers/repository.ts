// contractmind-repository: natural-language search over the 650 CUAD v1 + MAUD contracts
// the web app's Library uses. Same parser, filters and BM25 + semantic ranking (src/repository/query.ts).

import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { Bm25, CLAUSE_KEYS, describeFilters, parseQueryRules, rank } from "../../../src/repository/query";
import { cosineAt, type Corpus, type CorpusContract } from "../../../src/repository/corpus";
import { CONTRACT_ID, fail, json, type ServerContext } from "../shared";

const brief = (c: CorpusContract) => ({
  id: c.id,
  title: c.title,
  dataset: c.dataset,
  contractType: c.contractType,
  parties: c.parties.slice(0, 4),
  date: c.date || null,
  governingLaw: c.governingLaw || null,
  liabilityCap: { type: c.cap.type, amountUSD: c.cap.amountUSD, text: c.cap.text.slice(0, 240) || null },
  clauses: Object.entries(c.flags).filter(([, v]) => v).map(([k]) => k),
});

export function create(ctx: ServerContext): McpServer {
  const server = new McpServer(
    { name: "contractmind-repository", version: "0.1.0" },
    {
      instructions:
        "Search 650 real contracts (CUAD v1 + MAUD, The Atticus Project, CC BY 4.0). Use search_contracts with a plain-language question " +
        '(e.g. "liability caps below $1M under New York law"), then get_contract for the full text. Cite contracts by id.',
    }
  );

  let bm25: { key: string; index: Bm25 } | null = null;
  const bm25For = (corpus: Corpus) => {
    const key = `${corpus.builtAt}:${corpus.contracts.length}`;
    if (bm25?.key !== key) bm25 = { key, index: new Bm25(corpus.contracts.map((c) => `${c.title} ${c.contractType} ${c.summary}`)) };
    return bm25.index;
  };

  server.registerTool(
    "search_contracts",
    {
      title: "Search contracts",
      description:
        "Natural-language search over 650 CUAD v1 and MAUD contracts. The question is turned into filters (liability cap amount, uncapped liability, " +
        "governing law, contract type, dataset, clause types, renewal notice days, party) and the matches are ranked by meaning + BM25 keywords.",
      inputSchema: {
        query: z.string().min(1).max(500).describe('e.g. "contracts with liability caps below $1M under New York law"'),
        limit: z.number().int().min(1).max(50).default(10),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ query, limit }) => {
      const corpus = await ctx.data.corpus();
      const parsed = parseQueryRules(query);
      let semantic: ((c: CorpusContract) => number | undefined) | undefined;
      let ranking = "bm25";
      const gemini = ctx.gemini();
      if (parsed.text.trim() && gemini) {
        const vectors = await ctx.data.vectors();
        if (vectors) {
          try {
            const [qv] = await gemini.embed([parsed.text], "RETRIEVAL_QUERY", vectors.dim);
            semantic = (c) => {
              const i = vectors.index.get(c.id);
              return i === undefined ? undefined : cosineAt(vectors, i, qv);
            };
            ranking = "semantic+bm25";
          } catch {
            /* keyword ranking still works */
          }
        }
      }
      const results = rank(corpus.contracts, parsed, bm25For(corpus), semantic);
      return json({
        query,
        filters: describeFilters(parsed.filters).map((f) => f.label),
        searchText: parsed.text,
        ranking,
        totalMatches: results.length,
        results: results.slice(0, limit).map((r) => ({ ...brief(r.c), score: Number(r.score.toFixed(4)) })),
      });
    }
  );

  server.registerTool(
    "get_contract",
    {
      title: "Get contract",
      description: "Metadata and full text of one contract by id (e.g. CUAD-0012). Long texts are returned in pages: use offset to continue.",
      inputSchema: {
        id: z.string().regex(CONTRACT_ID),
        offset: z.number().int().min(0).default(0),
        maxChars: z.number().int().min(500).max(100_000).default(20_000),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ id, offset, maxChars }) => {
      const corpus = await ctx.data.corpus();
      const c = corpus.contracts.find((x) => x.id === id);
      if (!c) return fail(`No contract with id ${id}.`);
      const text = await ctx.data.text(id);
      const end = Math.min(text.length, offset + maxChars);
      return json({ ...brief(c), source: c.source, summary: c.summary, totalChars: text.length, offset, nextOffset: end < text.length ? end : null, text: text.slice(offset, end) });
    }
  );

  server.registerTool(
    "corpus_stats",
    {
      title: "Repository statistics",
      description: "Counts across the repository: datasets, governing laws, contract types, clause types and stated dollar liability caps.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const { contracts, sources, builtAt } = await ctx.data.corpus();
      const count = (vals: string[]) => Object.entries(vals.reduce<Record<string, number>>((m, v) => ((m[v] = (m[v] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]);
      const caps = contracts.map((c) => c.cap.amountUSD).filter((v): v is number => v != null).sort((a, b) => a - b);
      return json({
        builtAt,
        total: contracts.length,
        sources,
        byDataset: Object.fromEntries(count(contracts.map((c) => c.dataset))),
        topGoverningLaws: Object.fromEntries(count(contracts.map((c) => c.governingLaw || "Not found")).slice(0, 15)),
        topContractTypes: Object.fromEntries(count(contracts.map((c) => c.contractType)).slice(0, 15)),
        clauseTypes: Object.fromEntries(Object.keys(CLAUSE_KEYS).map((k) => [k, contracts.filter((c) => c.flags[k]).length])),
        dollarCaps: { count: caps.length, minUSD: caps[0] ?? null, medianUSD: caps[Math.floor(caps.length / 2)] ?? null, maxUSD: caps[caps.length - 1] ?? null },
      });
    }
  );

  server.registerResource(
    "contract",
    new ResourceTemplate("contract://{id}", { list: undefined }),
    { title: "Contract text", description: "Full text of a repository contract", mimeType: "text/plain" },
    async (uri, { id }) => {
      const cid = String(id);
      if (!CONTRACT_ID.test(cid)) throw new Error(`Unknown contract id: ${cid}`);
      return { contents: [{ uri: uri.href, mimeType: "text/plain", text: await ctx.data.text(cid) }] };
    }
  );

  return server;
}
