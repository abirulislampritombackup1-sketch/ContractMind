#!/usr/bin/env node
// Embeds every contract's key-terms summary so the Library can search by meaning.
// Run once after build-corpus.mjs, with your own Gemini key (never committed):
//
//   GEMINI_API_KEY=... node scripts/repository/embed-corpus.mjs
//   (PowerShell:  $env:GEMINI_API_KEY="..."; node scripts/repository/embed-corpus.mjs)
//
// Writes public/repository/vectors.bin (int8, DIM values per contract, in corpus order)
// and public/repository/vectors.json (model, dimension, scale, ids). Without these files
// the Library still works, using keyword ranking plus filters.

import fs from "node:fs";
import path from "node:path";

const KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001";
const DIM = Number(process.env.REPO_EMBEDDING_DIM || 256);
// The free tier counts every text in a batch as one request, 100 per minute; 50 per batch
// with a pause between batches stays inside that. Paid keys can raise both.
const BATCH = Math.min(100, Number(process.env.REPO_EMBED_BATCH || 50));
const PAUSE_MS = Number(process.env.REPO_EMBED_PAUSE_MS ?? 35000);
const OUT = path.resolve("public/repository");

if (!KEY) {
  console.error("Set GEMINI_API_KEY first (it is only used for this run and is not saved).");
  process.exit(1);
}
const corpus = JSON.parse(fs.readFileSync(path.join(OUT, "corpus.json"), "utf8"));
const items = corpus.contracts;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function embedBatch(texts) {
  const body = JSON.stringify({
    requests: texts.map((text) => ({ model: `models/${MODEL}`, content: { parts: [{ text }] }, taskType: "RETRIEVAL_DOCUMENT", outputDimensionality: DIM })),
  });
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:batchEmbedContents`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": KEY },
      body,
    });
    if (res.ok) {
      const data = await res.json();
      if (data.embeddings?.length !== texts.length) throw new Error("Wrong number of vectors returned.");
      return data.embeddings.map((e) => e.values);
    }
    const detail = await res.text();
    if (![429, 500, 502, 503, 504].includes(res.status)) throw new Error(`Embedding failed (${res.status}): ${detail.slice(0, 300)}`);
    // A daily quota will not recover by retrying: stop now (progress so far is checkpointed).
    if (/per day/i.test(detail)) {
      const when = detail.match(/retry in (\d+h)?(\d+m)?/i);
      const eta = when && (when[1] || when[2]) ? ` (resets in about ${(when[1] || "") + (when[2] || "")})` : "";
      throw new Error(`The embedding quota for today is used up${eta}. Run this again later: it resumes from the last saved batch.`);
    }
    // Google says how long to wait ("Please retry in 10.3s"); otherwise back off.
    const asked = Number(detail.match(/retry in ([\d.]+)s/i)?.[1]);
    const wait = Number.isFinite(asked) ? Math.ceil(asked * 1000) + 1000 : Math.min(60000, 2000 * 2 ** (attempt + 1));
    console.warn(`  ${res.status}, retrying in ${Math.round(wait / 1000)}s…`);
    await sleep(wait);
  }
  throw new Error("Embedding kept failing; try again later.");
}

// Progress is saved after every batch, so a run stopped by rate limits resumes where it
// left off instead of starting again (the checkpoint is git-ignored and removed at the end).
const CHECKPOINT = path.join(OUT, ".vectors.partial.json");
const sameRun = (c) => c && c.model === MODEL && c.dim === DIM && c.builtAt === corpus.builtAt;
let saved = null;
try {
  saved = JSON.parse(fs.readFileSync(CHECKPOINT, "utf8"));
} catch {}
const vectors = sameRun(saved) ? saved.vectors : [];
if (vectors.length) console.log(`Resuming from ${vectors.length} / ${items.length} (checkpoint).`);
for (let i = vectors.length; i < items.length; i += BATCH) {
  const batch = items.slice(i, i + BATCH);
  vectors.push(...(await embedBatch(batch.map((c) => c.summary))));
  fs.writeFileSync(CHECKPOINT, JSON.stringify({ model: MODEL, dim: DIM, builtAt: corpus.builtAt, vectors }));
  console.log(`Embedded ${Math.min(i + BATCH, items.length)} / ${items.length}`);
  if (i + BATCH < items.length) await sleep(PAUSE_MS); // stay inside the per-minute limit
}

// L2-normalise, then quantise to int8 with one shared scale (cosine is preserved up to rounding).
const norm = vectors.map((v) => {
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
});
// A loop, not Math.max(...array): spreading 650 × DIM values overflows the call stack.
let maxAbs = 0;
for (const v of norm) for (const x of v) if (Math.abs(x) > maxAbs) maxAbs = Math.abs(x);
maxAbs ||= 1;
const scale = 127 / maxAbs;
const bin = new Int8Array(items.length * DIM);
norm.forEach((v, i) => v.forEach((x, j) => (bin[i * DIM + j] = Math.max(-127, Math.min(127, Math.round(x * scale))))));
fs.writeFileSync(path.join(OUT, "vectors.bin"), Buffer.from(bin.buffer));
fs.writeFileSync(
  path.join(OUT, "vectors.json"),
  JSON.stringify({ model: MODEL, dim: DIM, scale, count: items.length, builtAt: new Date().toISOString(), ids: items.map((c) => c.id) })
);
console.log(`Wrote vectors for ${items.length} contracts (${(bin.byteLength / 1024).toFixed(0)} KB).`);
fs.rmSync(CHECKPOINT, { force: true });
