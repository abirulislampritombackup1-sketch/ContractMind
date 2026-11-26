// contractmind-gold: compare clauses with the 30-clause Gold Standard library and flag
// required protections a contract seems to lack. Matching is the web app's own
// (src/rag/goldMatch.ts): embedding similarity with the same threshold.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { GOLD_STANDARD_CLAUSES } from "../../../src/data/goldStandards";
import { goldForJurisdiction, goldQueryText, isEuContract, matchGold } from "../../../src/rag/goldMatch";
import { chunkPages } from "../../../src/rag/chunker";
import { cosine } from "../../../src/rag/retriever";
import { RAG_CONFIG } from "../../../src/rag/config";
import type { GoldStandardClause } from "../../../src/types";
import { fail, json, NO_GEMINI, type Gemini, type ServerContext } from "../shared";

/** Contracts are cut into at most this many sections for the missing-protection check. */
export const MAX_SECTIONS = 300;
const DIM = RAG_CONFIG.embeddingDim;

const goldBrief = (g: GoldStandardClause) => ({ id: g.id, category: g.category, title: g.title, required: !!g.required, jurisdiction: g.jurisdiction ?? null });

export function create(ctx: ServerContext): McpServer {
  const server = new McpServer(
    { name: "contractmind-gold", version: "0.1.0" },
    { instructions: "Benchmark contract clauses against ContractMind's Gold Standard library (30 clauses). Similarity results are candidates: confirm by reading the quoted sections." }
  );

  // Gold vectors are embedded once per server process.
  let goldVecs: Promise<Float32Array[]> | null = null;
  const goldVectors = (g: Gemini) => {
    goldVecs ??= g.embed(GOLD_STANDARD_CLAUSES.map(goldQueryText), "RETRIEVAL_QUERY", DIM);
    goldVecs.catch(() => (goldVecs = null));
    return goldVecs;
  };

  server.registerTool(
    "list_gold_clauses",
    {
      title: "List gold clauses",
      description: "The Gold Standard clause library: id, category, title, whether it is a required protection, market source and full text.",
      inputSchema: { category: z.string().optional().describe("Filter by category, e.g. Indemnification") },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ category }) => {
      const list = GOLD_STANDARD_CLAUSES.filter((g) => !category || g.category.toLowerCase().includes(category.toLowerCase()));
      return json({ count: list.length, clauses: list.map((g) => ({ ...goldBrief(g), marketSource: g.marketSource, rationale: g.rationale, standardText: g.standardText })) });
    }
  );

  server.registerTool(
    "compare_to_gold",
    {
      title: "Compare a clause to the gold standard",
      description: "Finds the gold clauses most similar to the given clause text (cosine similarity of gemini-embedding-001 vectors) and returns them with their standard wording.",
      inputSchema: { clauseText: z.string().min(20).max(20_000), topK: z.number().int().min(1).max(10).default(3) },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ clauseText, topK }) => {
      const gemini = ctx.gemini();
      if (!gemini) return fail(NO_GEMINI);
      const [gv, [qv]] = await Promise.all([goldVectors(gemini), gemini.embed([clauseText], "RETRIEVAL_DOCUMENT", DIM)]);
      const ranked = GOLD_STANDARD_CLAUSES.map((g, i) => ({ g, similarity: cosine(qv, gv[i]) }))
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, topK);
      return json({
        threshold: RAG_CONFIG.goldMinSimilarity,
        matches: ranked.map(({ g, similarity }) => ({ ...goldBrief(g), similarity: Number(similarity.toFixed(4)), aboveThreshold: similarity >= RAG_CONFIG.goldMinSimilarity, standardText: g.standardText, rationale: g.rationale })),
      });
    }
  );

  server.registerTool(
    "missing_protections",
    {
      title: "Find missing protections",
      description:
        "Splits a contract into heading-aware sections, matches every gold clause to its most similar sections, and lists required protections with no " +
        "similar section. GDPR clauses count as required only for EU/UK contracts or contracts that mention the GDPR.",
      inputSchema: { text: z.string().min(200).describe("Full contract text (Markdown headings help)") },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ text }) => {
      const gemini = ctx.gemini();
      if (!gemini) return fail(NO_GEMINI);
      const chunks = chunkPages([{ page: 0, markdown: text }], { maxChars: RAG_CONFIG.chunkSize, overlapChars: RAG_CONFIG.chunkOverlap }).slice(0, MAX_SECTIONS);
      const gold = goldForJurisdiction(text);
      const [gv, cv] = await Promise.all([goldVectors(gemini), gemini.embed(chunks.map((c) => c.embedText), "RETRIEVAL_DOCUMENT", DIM)]);
      const result = matchGold(chunks, cv, gold, gv, { threshold: RAG_CONFIG.goldMinSimilarity, perGold: 1, maxMatched: gold.length });
      const section = (h: { chunk: { headingPath: string; text: string }; score: number } | undefined) =>
        h ? { heading: h.chunk.headingPath || null, similarity: Number(h.score.toFixed(4)), excerpt: h.chunk.text.slice(0, 300) } : null;
      return json({
        euOrUkContract: isEuContract(text),
        sections: chunks.length,
        threshold: RAG_CONFIG.goldMinSimilarity,
        possiblyMissing: result.possiblyMissing.map((m) => ({ ...goldBrief(m.gold), bestSection: section(m.hits[0]), rationale: m.gold.rationale })),
        matched: result.matched.map((m) => ({ ...goldBrief(m.gold), bestSection: section(m.hits[0]) })),
      });
    }
  );

  return server;
}
