// Pure Gold Standard matching: no network, no IndexedDB, no pdf.js.
// Shared by the web app (via goldIndex.ts / services/gemini.ts) and the MCP servers (mcp/).

import { GoldStandardClause } from "../types";
import { GOLD_STANDARD_CLAUSES } from "../data/goldStandards";
import type { Chunk } from "./chunker";
import { cosine } from "./retriever";

export interface GoldMatch {
  gold: GoldStandardClause;
  /** Best contract sections for this gold clause, highest similarity first. */
  hits: { chunk: Chunk; score: number }[];
  best: number; // similarity of the best section (0 when there is none)
}

export interface GoldRetrieval {
  matched: GoldMatch[]; // best >= threshold, strongest first
  possiblyMissing: GoldMatch[]; // required clauses below the threshold
}

/** Embedding text for a gold clause (used as a search query against the contract). */
export const goldQueryText = (g: GoldStandardClause) => `${g.category}: ${g.title}. ${g.standardText}`;

/** Pure matching step, kept separate so it can be tested with hand-made vectors. */
export function matchGold(
  chunks: Chunk[],
  chunkVecs: ArrayLike<number>[],
  gold: GoldStandardClause[],
  goldVecs: ArrayLike<number>[],
  opts: { threshold: number; perGold?: number; maxMatched?: number }
): GoldRetrieval {
  const perGold = opts.perGold ?? 2;
  const all: GoldMatch[] = gold.map((g, gi) => {
    const hits = chunks
      .map((chunk, ci) => ({ chunk, score: cosine(goldVecs[gi], chunkVecs[ci]) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, perGold);
    return { gold: g, hits, best: hits[0]?.score ?? 0 };
  });
  const matched = all
    .filter((m) => m.best >= opts.threshold)
    .sort((a, b) => b.best - a.best)
    .slice(0, opts.maxMatched ?? 8);
  const possiblyMissing = all.filter((m) => m.gold.required && m.best < opts.threshold);
  return { matched, possiblyMissing };
}

const EU_LAW = /laws? of (?:the )?(?:Republic of |Federal Republic of |Kingdom of )?(Ireland|Germany|France|the Netherlands|Netherlands|Belgium|Luxembourg|Spain|Italy|Portugal|Austria|Sweden|Denmark|Finland|Poland|Czech Republic|Greece|England|England and Wales|Scotland|the United Kingdom|United Kingdom)\b/i;

/** True when the contract is under EU/UK law or deals with EU data protection. */
export const isEuContract = (text: string) => EU_LAW.test(text) || /\bGDPR\b|General Data Protection Regulation|Regulation \(EU\) 2016\/679|UK GDPR|Data Protection Act 2018/i.test(text);

/**
 * Gold clauses with a jurisdiction (GDPR processing and transfers) are required only for
 * EU/UK contracts; for others they are still compared when the contract has a similar section.
 */
export function goldForJurisdiction(text: string) {
  const eu = isEuContract(text);
  return GOLD_STANDARD_CLAUSES.map((g) => (g.jurisdiction ? { ...g, required: eu } : g));
}
