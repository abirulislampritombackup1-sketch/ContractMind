// Gold Standard RAG: embeds the gold clause library once (cached in IndexedDB), then
// finds, for every gold clause, the contract sections that are most similar to it.
//
//   matched gold clauses → sent with their best contract sections to the benchmark agent
//   required gold clauses with no similar section → "possibly missing" protections,
//   which the agent then confirms (missing / present / not applicable)

import { GoldStandardClause } from "../types";
import { Chunk } from "./chunker";
import { RAG_CONFIG } from "./config";
import { embedTexts } from "./embedder";
import { activeEmbeddingModel, goldMinSimilarity } from "../services/localLLM";
import { createStore, VectorStore } from "./vectorStore";
import { sha256 } from "./index";

export { goldQueryText, matchGold } from "./goldMatch";
export type { GoldMatch, GoldRetrieval } from "./goldMatch";
import { goldQueryText, matchGold, type GoldRetrieval } from "./goldMatch";

let store: VectorStore | null = null;
let memo: { key: string; vecs: Promise<Float32Array[]> } | null = null;

/** Gold clause vectors, embedded once per library version / embedding settings. */
export async function goldVectors(gold: GoldStandardClause[]): Promise<Float32Array[]> {
  const texts = gold.map(goldQueryText);
  const key = ["gold", await sha256(texts.join("\n§\n")), activeEmbeddingModel(), RAG_CONFIG.embeddingDim].join(":");
  if (memo?.key === key) return memo.vecs;
  const vecs = (async () => {
    store ??= createStore();
    const cached = await store.get(key).catch(() => undefined);
    if (cached?.vectors.length === gold.length) return cached.vectors;
    const v = await embedTexts(texts, "RETRIEVAL_QUERY");
    await store
      .put({ key, name: "gold-standard-library", createdAt: Date.now(), pageCount: 0, lowTextPages: [], chunks: [], vectors: v })
      .catch(() => {});
    return v;
  })();
  memo = { key, vecs };
  vecs.catch(() => (memo = null));
  return vecs;
}

/** Retrieves gold clauses for a contract index (chunks + vectors from indexDocument). */
export async function retrieveGold(
  index: { chunks: Chunk[]; vectors: Float32Array[] },
  gold: GoldStandardClause[],
  opts: { threshold?: number } = {}
): Promise<GoldRetrieval> {
  const goldVecs = await goldVectors(gold);
  return matchGold(index.chunks, index.vectors, gold, goldVecs, { threshold: opts.threshold ?? goldMinSimilarity() });
}
