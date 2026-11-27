// Private mode: every AI call runs on a local Ollama server instead of Gemini, so the
// contract never leaves the machine (or the user's own tunnel).
//
// The adapter turns a Gemini generateContent body into an Ollama /api/chat request and
// returns a Response shaped like Gemini's (candidates[0].content.parts[0].text,
// usageMetadata), so nothing downstream has to know which provider answered.

import { RAG_CONFIG } from "../rag/config";

const env = (((import.meta as any).env ?? {}) as Record<string, string | undefined>);

export const LOCAL_DEFAULTS = {
  url: env.VITE_OLLAMA_URL || "http://localhost:11434",
  /** Main model for every agent. Can be changed in the Private mode panel. */
  model: env.VITE_OLLAMA_MODEL || "qwen3:8b",
  /** Used for Opposing Counsel when installed (a reasoning model). */
  reasoning: env.VITE_OLLAMA_REASONING_MODEL || "deepseek-r1:8b",
  /** Used for requests that carry page images when installed. */
  vision: env.VITE_OLLAMA_VISION_MODEL || "qwen2.5vl:7b",
  embed: env.VITE_OLLAMA_EMBED_MODEL || "nomic-embed-text",
  /**
   * Gold Standard match threshold for local vectors. nomic-embed-text scores are higher across
   * the board (an unrelated paragraph scores 0.38-0.57 against gold clauses; clear matches
   * 0.75-0.88), so Gemini's 0.6 would mark every clause as present.
   */
  goldMinSimilarity: Number(env.VITE_OLLAMA_GOLD_MIN_SIMILARITY) || 0.72,
  /**
   * Smallest context window; longer prompts get more. Kept small on purpose: the KV cache grows
   * with it, and on an 8 GB GPU qwen3:8b only stays fully on the GPU at 8K (measured: 68 output
   * tokens/s at 8K, 47 at 10K, 22 at 20K when part of it spills to the CPU).
   */
  numCtx: Number(env.VITE_OLLAMA_NUM_CTX) || 8192,
  /** Local models are slower than the cloud, especially on CPU. */
  timeoutMs: Number(env.VITE_OLLAMA_TIMEOUT_MS) || 10 * 60 * 1000,
};

const KEYS = { provider: "cm.provider", url: "cm.ollamaUrl", model: "cm.ollamaModel" };
const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {}
};

// ── Provider switch ──────────────────────────────────────────────────────────
export type Provider = "gemini" | "ollama";
const listeners = new Set<(p: Provider) => void>();

export const getProvider = (): Provider => (read(KEYS.provider) === "ollama" ? "ollama" : "gemini");
export const isPrivate = () => getProvider() === "ollama";
export function setProvider(p: Provider) {
  write(KEYS.provider, p === "ollama" ? "ollama" : null);
  listeners.forEach((fn) => fn(p));
}
export function onProviderChange(fn: (p: Provider) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const ollamaUrl = () => (read(KEYS.url) || LOCAL_DEFAULTS.url).trim().replace(/\/+$/, "");
export const setOllamaUrl = (url: string) => write(KEYS.url, url.trim() ? url.trim() : null);
export const localModel = () => read(KEYS.model) || LOCAL_DEFAULTS.model;
export const setLocalModel = (m: string) => write(KEYS.model, m.trim() ? m.trim() : null);

/** Gold Standard threshold for the active embedding model. */
export const goldMinSimilarity = () => (isPrivate() ? LOCAL_DEFAULTS.goldMinSimilarity : RAG_CONFIG.goldMinSimilarity);

/** Cache keys for vectors: Ollama and Gemini vectors must never be mixed. */
export const activeEmbeddingModel = () => (isPrivate() ? `ollama:${LOCAL_DEFAULTS.embed}` : RAG_CONFIG.embeddingModel);

const uiBn = () => read("cm-lang") === "bn";
const M = (en: string, bn: string) => (uiBn() ? bn : en);

// ── Which local models exist ─────────────────────────────────────────────────
let installed: string[] | null = null;
export const hasModel = (names: string[], want: string) =>
  names.some((n) => n === want || n === `${want}:latest` || (!want.includes(":") && n.startsWith(`${want}:`)));

export type OllamaCheck = { ok: true; models: string[]; missing: string[] } | { ok: false; error: string };

/** GET /api/tags: is Ollama reachable, and which models are pulled. */
export async function checkOllama(url = ollamaUrl(), fetchImpl: typeof fetch = fetch): Promise<OllamaCheck> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const res = await fetchImpl(`${url.replace(/\/+$/, "")}/api/tags`, { signal: ctrl.signal });
    if (!res.ok) return { ok: false, error: `Ollama answered ${res.status}` };
    const data = await res.json();
    const models: string[] = (data?.models || []).map((m: any) => String(m?.name || m?.model || "")).filter(Boolean);
    installed = models;
    const missing = [localModel(), LOCAL_DEFAULTS.embed].filter((m) => !hasModel(models, m));
    return { ok: true, models, missing };
  } catch (e: any) {
    return { ok: false, error: e?.name === "AbortError" ? "no answer within 4 s" : e?.message || "not reachable" };
  } finally {
    clearTimeout(timer);
  }
}

export type LocalRole = "reasoning";

/** The main model, or a specialist (reasoning / vision) when it is installed. */
export function pickModel(role: LocalRole | undefined, hasImages: boolean): string {
  const main = localModel();
  const want = hasImages ? LOCAL_DEFAULTS.vision : role === "reasoning" ? LOCAL_DEFAULTS.reasoning : main;
  return want !== main && installed && hasModel(installed, want) ? want : main;
}

/** For tests: set the list of installed models without calling Ollama. */
export function __setInstalledForTests(models: string[] | null) {
  installed = models;
}

// ── Request mapping ──────────────────────────────────────────────────────────
export class LocalUnsupportedError extends Error {}

/** Gemini's OpenAPI-subset schema ("STRING", "OBJECT") → JSON Schema ("string", "object"). */
export function toJsonSchema(s: any): any {
  if (Array.isArray(s)) return s.map(toJsonSchema);
  if (!s || typeof s !== "object") return s;
  const out: any = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === "type" && typeof v === "string") out.type = v.toLowerCase();
    else if (k === "properties" && v && typeof v === "object")
      out.properties = Object.fromEntries(Object.entries(v).map(([p, ps]) => [p, toJsonSchema(ps)]));
    else if (k === "items") out.items = toJsonSchema(v);
    else if (k !== "nullable" && k !== "propertyOrdering") out[k] = v;
  }
  return out;
}

const partsText = (parts: any[] = []) => parts.map((p) => (typeof p?.text === "string" ? p.text : "")).filter(Boolean).join("\n\n");

/** Gemini generateContent body → Ollama /api/chat body. */
export function toOllama(body: any, model: string, opts: { think?: boolean } = {}) {
  const messages: any[] = [];
  const system = partsText(body?.systemInstruction?.parts);
  if (system) messages.push({ role: "system", content: system });

  for (const c of body?.contents || []) {
    const parts: any[] = c?.parts || [];
    const images: string[] = [];
    for (const p of parts) {
      if (!p?.inlineData) continue;
      if (/^image\//.test(p.inlineData.mimeType || "")) images.push(p.inlineData.data);
      else
        throw new LocalUnsupportedError(
          M(
            "Private mode can't read this file directly (local models take text and images, not PDF files). Use a PDF with selectable text, or switch to Cloud.",
            "প্রাইভেট মোড এই ফাইল সরাসরি পড়তে পারে না (লোকাল মডেল লেখা ও ছবি নেয়, PDF ফাইল নয়)। লেখা নির্বাচনযোগ্য PDF দিন, অথবা ক্লাউডে যান।"
          )
        );
    }
    messages.push({ role: c?.role === "model" ? "assistant" : "user", content: partsText(parts), ...(images.length ? { images } : {}) });
  }

  const gc = body?.generationConfig || {};
  const format = gc.responseSchema ? toJsonSchema(gc.responseSchema) : gc.responseMimeType === "application/json" ? "json" : undefined;
  // Ollama silently drops the start of a prompt longer than num_ctx, so the window grows with
  // the prompt (about 3.5 characters per token) plus room for a realistic answer: agents ask
  // for up to 8K output tokens but write about 1.5-3K, and reserving the full 8K would push
  // every request out of GPU memory. Rounded up to 2K steps, up to 32K tokens.
  const chars = messages.reduce((n, m) => n + m.content.length, 0) + (format ? JSON.stringify(format).length : 0);
  const need = Math.ceil(chars / 3.5) + Math.min(Number(gc.maxOutputTokens) || 2048, 3072);
  const numCtx = Math.min(Math.max(LOCAL_DEFAULTS.numCtx, Math.ceil(need / 2048) * 2048), 32768);
  const options: Record<string, number> = { num_ctx: numCtx };
  if (typeof gc.temperature === "number") options.temperature = gc.temperature;
  if (typeof gc.maxOutputTokens === "number") options.num_predict = gc.maxOutputTokens;

  return {
    model,
    messages,
    stream: false,
    keep_alive: "5m",
    options,
    ...(format ? { format } : {}),
    ...(opts.think === false ? { think: false } : {}),
  };
}

/** Reasoning models may put their thinking inline; only the answer is kept. */
export const stripThinking = (s: string) => s.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

const json = (data: any, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

/** Ollama /api/chat result → a Response shaped like Gemini's generateContent. */
export function fromOllama(data: any): Response {
  const prompt = Number(data?.prompt_eval_count) || 0;
  const out = Number(data?.eval_count) || 0;
  const secs = Number(data?.eval_duration) / 1e9;
  return json({
    candidates: [
      {
        content: { role: "model", parts: [{ text: stripThinking(String(data?.message?.content || "")) }] },
        finishReason: data?.done_reason === "length" ? "MAX_TOKENS" : "STOP",
      },
    ],
    usageMetadata: { promptTokenCount: prompt, candidatesTokenCount: out, totalTokenCount: prompt + out },
    local: { model: data?.model, tokensPerSecond: secs > 0 ? Math.round((out / secs) * 10) / 10 : undefined },
  });
}

const unreachable = (url: string) =>
  M(
    `Ollama is not reachable at ${url}. Start Ollama (and allow this site in OLLAMA_ORIGINS), or switch back to Cloud.`,
    `${url}-এ Ollama পাওয়া যাচ্ছে না। Ollama চালু করুন (এবং OLLAMA_ORIGINS-এ এই সাইটকে অনুমতি দিন), অথবা ক্লাউডে ফিরে যান।`
  );

export type LocalCallOptions = { role?: LocalRole; fetchImpl?: typeof fetch; timeoutMs?: number };

/** Same contract as callGemini: the Response (ok or not) and the model that produced it. */
export async function ollamaGenerate(body: any, opts: LocalCallOptions = {}): Promise<{ res: Response; model: string }> {
  const doFetch = opts.fetchImpl ?? fetch;
  const url = ollamaUrl();
  const hasImages = (body?.contents || []).some((c: any) => (c?.parts || []).some((p: any) => /^image\//.test(p?.inlineData?.mimeType || "")));
  const model = pickModel(opts.role, hasImages);
  const label = `ollama:${model}`;
  // Gemini's "think a little" becomes "don't think" locally (much faster); reasoning models keep thinking.
  let think: boolean | undefined = body?.generationConfig?.thinkingConfig && opts.role !== "reasoning" ? false : undefined;

  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? LOCAL_DEFAULTS.timeoutMs);
    let res: Response;
    try {
      res = await doFetch(`${url}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toOllama(body, model, { think })),
        signal: ctrl.signal,
      });
    } catch (e: any) {
      if (e?.name === "AbortError") throw new Error(M(`${label} did not finish within ${Math.round((opts.timeoutMs ?? LOCAL_DEFAULTS.timeoutMs) / 1000)} s.`, `${label} নির্ধারিত সময়ে শেষ করতে পারেনি।`));
      throw new Error(unreachable(url));
    } finally {
      clearTimeout(timer);
    }
    if (res.ok) return { res: fromOllama(await res.json()), model: label };

    const detail = await res.text().catch(() => "");
    let message = detail;
    try {
      message = JSON.parse(detail)?.error || detail;
    } catch {}
    // A model without a thinking mode rejects `think`; ask again without it.
    if (res.status === 400 && think !== undefined && /think/i.test(message)) {
      think = undefined;
      continue;
    }
    return { res: json({ error: { message: String(message).slice(0, 400) } }, res.status), model: label };
  }
  throw new Error(unreachable(url));
}

/**
 * Embeddings from Ollama (/api/embed), in input order. nomic-embed-text expects a task
 * prefix ("search_query: " / "search_document: "), so it is added for that model.
 */
export async function ollamaEmbed(texts: string[], taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY", fetchImpl: typeof fetch = fetch): Promise<number[][]> {
  const url = ollamaUrl();
  const model = LOCAL_DEFAULTS.embed;
  const prefix = /nomic-embed/i.test(model) ? (taskType === "RETRIEVAL_QUERY" ? "search_query: " : "search_document: ") : "";
  let res: Response;
  try {
    res = await fetchImpl(`${url}/api/embed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, input: texts.map((t) => prefix + t), keep_alive: "5m", truncate: true }),
    });
  } catch {
    throw new Error(unreachable(url));
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(
      res.status === 404
        ? M(`The local embedding model "${model}" is not installed. Run: ollama pull ${model}`, `লোকাল এমবেডিং মডেল "${model}" ইনস্টল নেই। চালান: ollama pull ${model}`)
        : `Ollama embedding failed (${res.status}) ${detail.slice(0, 200)}`
    );
  }
  const data = await res.json();
  const vecs: number[][] = data?.embeddings || [];
  if (vecs.length !== texts.length) throw new Error(`Ollama returned ${vecs.length} vectors for ${texts.length} texts.`);
  return vecs;
}
