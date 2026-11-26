// Shared plumbing for the ContractMind MCP servers: where the contract repository is read
// from (local files for stdio, the deployed site's static files for HTTP), and a small
// server-side Gemini client. The servers reuse the web app's pure modules from src/.

import { gunzipSync } from "node:zlib";
import type { Corpus, CorpusVectors } from "../../src/repository/corpus";

/** Contract ids look like CUAD-0001 / MAUD-0055 / EDGAR-0001; anything else is rejected (no path tricks). */
export const CONTRACT_ID = /^(CUAD|MAUD|EDGAR)-\d{4,6}$/;

export interface DataSource {
  corpus(): Promise<Corpus>;
  text(id: string): Promise<string>;
  vectors(): Promise<CorpusVectors | null>;
}

const decodeMaybeGzip = (buf: Uint8Array) => (buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf).toString("utf8") : new TextDecoder().decode(buf));

function vectorsFrom(meta: any, bin: Uint8Array): CorpusVectors | null {
  const vectors = new Int8Array(bin.buffer, bin.byteOffset, bin.byteLength);
  if (!meta || vectors.length !== meta.count * meta.dim) return null;
  return { dim: meta.dim, model: meta.model, vectors, index: new Map<string, number>(meta.ids.map((id: string, i: number) => [id, i])) };
}

function memoize<T>(load: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | null = null;
  return () => {
    p ??= load();
    p.catch(() => (p = null));
    return p;
  };
}

/** Reads public/repository/* from disk (stdio servers). */
export function fsSource(repositoryDir: string): DataSource {
  return {
    corpus: memoize(async () => {
      const fs = await import("node:fs/promises");
      return JSON.parse(await fs.readFile(`${repositoryDir}/corpus.json`, "utf8"));
    }),
    async text(id) {
      if (!CONTRACT_ID.test(id)) throw new Error(`Unknown contract id: ${id}`);
      const fs = await import("node:fs/promises");
      return decodeMaybeGzip(await fs.readFile(`${repositoryDir}/texts/${id}.txt.gz`));
    },
    vectors: memoize(async () => {
      const fs = await import("node:fs/promises");
      try {
        const meta = JSON.parse(await fs.readFile(`${repositoryDir}/vectors.json`, "utf8"));
        return vectorsFrom(meta, await fs.readFile(`${repositoryDir}/vectors.bin`));
      } catch {
        return null;
      }
    }),
  };
}

/** Reads /repository/* from the deployed site (HTTP server on Vercel). */
export function httpSource(origin: string, fetchImpl: typeof fetch = fetch): DataSource {
  const get = async (p: string) => {
    const res = await fetchImpl(`${origin}/repository/${p}`);
    if (!res.ok) throw new Error(`${p}: HTTP ${res.status}`);
    return res;
  };
  return {
    corpus: memoize(async () => (await get("corpus.json")).json()),
    async text(id) {
      if (!CONTRACT_ID.test(id)) throw new Error(`Unknown contract id: ${id}`);
      return decodeMaybeGzip(new Uint8Array(await (await get(`texts/${id}.txt.gz`)).arrayBuffer()));
    },
    vectors: memoize(async () => {
      try {
        const meta = await (await get("vectors.json")).json();
        return vectorsFrom(meta, new Uint8Array(await (await get("vectors.bin")).arrayBuffer()));
      } catch {
        return null;
      }
    }),
  };
}

// ── Gemini (server-side key, never sent to the MCP client) ───────────────────

const UPSTREAM = "https://generativelanguage.googleapis.com/v1beta/models/";
const env = (k: string) => (typeof process !== "undefined" ? process.env[k] : undefined);
const MODELS = () => [env("MCP_GEMINI_MODEL") || "gemini-3.8-flash", env("MCP_GEMINI_FALLBACK_MODEL") || "gemini-3.5-flash", "gemini-3.5-flash-lite"];
const EMBEDDING_MODEL = () => env("MCP_GEMINI_EMBEDDING_MODEL") || "gemini-embedding-001";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Gemini {
  constructor(private key: string, private fetchImpl: typeof fetch = fetch) {}

  /** One model: up to `tries` attempts with backoff on overload/rate limits; a hung request is aborted after `timeoutMs`. */
  private async post(path: string, body: unknown, opts: { tries?: number; timeoutMs?: number } = {}): Promise<any> {
    const tries = opts.tries ?? 2;
    let last = "";
    for (let attempt = 0; attempt < tries; attempt++) {
      if (attempt) await sleep(2000 * attempt);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 45_000);
      let res: Response;
      try {
        res = await this.fetchImpl(UPSTREAM + path, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": this.key },
          body: JSON.stringify(body),
          signal: ctrl.signal,
        });
      } catch (e: any) {
        // A hang or network failure: retrying the same model would likely wait again.
        throw new Error(e?.name === "AbortError" ? `${path.split(":")[0]} did not respond in time` : `Gemini network error: ${e?.message || e}`);
      } finally {
        clearTimeout(timer);
      }
      if (res.ok) return res.json();
      last = `${res.status} ${(await res.text()).slice(0, 200)}`;
      if (![429, 500, 502, 503, 504].includes(res.status)) break;
    }
    throw new Error(`Gemini request failed: ${last}`);
  }

  /** JSON generation with a Gemini response schema; tries each model in the chain. */
  async generateJson<T = any>(prompt: string, responseSchema: unknown, opts: { lite?: boolean } = {}): Promise<T> {
    const chain = opts.lite ? MODELS().slice(-1) : MODELS();
    let lastError: unknown;
    for (const model of [...new Set(chain)]) {
      try {
        const data = await this.post(`${model}:generateContent`, {
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", responseSchema, temperature: 0 },
        });
        const text = (data?.candidates?.[0]?.content?.parts || []).map((p: any) => p.text || "").join("");
        return JSON.parse(text) as T;
      } catch (e) {
        lastError = e;
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  /** L2-normalised embeddings, batched 100 per request. */
  async embed(texts: string[], taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY", dim: number): Promise<Float32Array[]> {
    const model = EMBEDDING_MODEL();
    const out: Float32Array[] = [];
    for (let i = 0; i < texts.length; i += 100) {
      const batch = texts.slice(i, i + 100);
      const data = await this.post(`${model}:batchEmbedContents`, {
        requests: batch.map((text) => ({ model: `models/${model}`, content: { parts: [{ text }] }, taskType, outputDimensionality: dim })),
      });
      if (data?.embeddings?.length !== batch.length) throw new Error("Wrong number of vectors returned.");
      for (const e of data.embeddings) {
        const v = Float32Array.from(e.values as number[]);
        let n = 0;
        for (const x of v) n += x * x;
        n = Math.sqrt(n) || 1;
        out.push(v.map((x) => x / n));
      }
    }
    return out;
  }
}

/** What every server gets: the data, and Gemini only when the caller may spend quota. */
export interface ServerContext {
  data: DataSource;
  /** Returns a Gemini client, or null when no key is set / the HTTP caller is not authorised. */
  gemini: () => Gemini | null;
}

export function contextFrom(data: DataSource, allowGemini: boolean, fetchImpl: typeof fetch = fetch): ServerContext {
  let client: Gemini | null | undefined;
  return {
    data,
    gemini: () => {
      if (client !== undefined) return client;
      const key = env("GEMINI_API_KEY");
      client = allowGemini && key ? new Gemini(key, fetchImpl) : null;
      return client;
    },
  };
}

export const NO_GEMINI =
  "This tool needs Gemini: set GEMINI_API_KEY for the server (stdio), or send the MCP token as 'Authorization: Bearer <token>' (HTTP).";

/** Tool result helpers. */
export const json = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }], structuredContent: value as Record<string, unknown> });
export const fail = (message: string) => ({ content: [{ type: "text" as const, text: message }], isError: true });
