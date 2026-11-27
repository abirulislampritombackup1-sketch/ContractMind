import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __setInstalledForTests,
  activeEmbeddingModel,
  checkOllama,
  fromOllama,
  LocalUnsupportedError,
  ollamaEmbed,
  ollamaGenerate,
  pickModel,
  setLocalModel,
  setProvider,
  toJsonSchema,
  toOllama,
} from "./localLLM";
import { callGemini, geminiErrorMessage } from "./gemini";
import { __clearQueryCache, embedQueriesCached } from "../rag/embedder";
import { analysisKey } from "../utils/analysisCache";
import { DEFAULT_PLAYBOOKS } from "../data/playbooks";

// Node has no localStorage; a small in-memory one is enough for the provider switch.
const mem = new Map<string, string>();
(globalThis as any).localStorage ??= {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
};

const realFetch = globalThis.fetch;
const chatReply = (content: string, extra: any = {}) =>
  new Response(JSON.stringify({ model: "qwen3:8b", message: { role: "assistant", content }, done_reason: "stop", prompt_eval_count: 120, eval_count: 30, eval_duration: 1.5e9, ...extra }), { status: 200 });

beforeEach(() => {
  localStorage.clear();
  __setInstalledForTests(null);
  __clearQueryCache();
});
afterEach(() => {
  globalThis.fetch = realFetch;
  setProvider("gemini");
});

const SCHEMA = {
  type: "OBJECT",
  properties: { title: { type: "STRING" }, score: { type: "INTEGER" }, tags: { type: "ARRAY", items: { type: "STRING", enum: ["a", "b"] } } },
  required: ["title", "score", "tags"],
};

describe("Gemini request → Ollama request", () => {
  it("maps the schema to JSON Schema", () => {
    expect(toJsonSchema(SCHEMA)).toEqual({
      type: "object",
      properties: { title: { type: "string" }, score: { type: "integer" }, tags: { type: "array", items: { type: "string", enum: ["a", "b"] } } },
      required: ["title", "score", "tags"],
    });
  });

  it("maps system prompt, text, images, schema and options", () => {
    const req = toOllama(
      {
        systemInstruction: { parts: [{ text: "You are a reviewer." }] },
        contents: [
          { role: "user", parts: [{ text: "Excerpt A" }, { inlineData: { mimeType: "image/png", data: "QUJD" } }, { text: "Task" }] },
          { role: "model", parts: [{ text: "Earlier answer" }] },
        ],
        generationConfig: { responseMimeType: "application/json", responseSchema: SCHEMA, temperature: 0.1, maxOutputTokens: 8192, thinkingConfig: { thinkingLevel: "low" } },
      },
      "qwen3:8b",
      { think: false }
    );
    expect(req.model).toBe("qwen3:8b");
    expect(req.stream).toBe(false);
    expect(req.think).toBe(false);
    expect(req.messages).toEqual([
      { role: "system", content: "You are a reviewer." },
      { role: "user", content: "Excerpt A\n\nTask", images: ["QUJD"] },
      { role: "assistant", content: "Earlier answer" },
    ]);
    expect(req.format).toEqual(toJsonSchema(SCHEMA));
    expect(req.options).toMatchObject({ temperature: 0.1, num_predict: 8192 });
    expect(req.options.num_ctx).toBeGreaterThan(4096);
  });

  it("asks for plain JSON when there is no schema, and nothing for free text", () => {
    expect(toOllama({ contents: [], generationConfig: { responseMimeType: "application/json" } }, "m").format).toBe("json");
    expect("format" in toOllama({ contents: [], generationConfig: { temperature: 0.2 } }, "m")).toBe(false);
  });

  it("refuses a raw PDF part with a clear error instead of dropping it", () => {
    expect(() => toOllama({ contents: [{ parts: [{ inlineData: { mimeType: "application/pdf", data: "x" } }] }] }, "m")).toThrow(LocalUnsupportedError);
  });
});

describe("Ollama response → Gemini response", () => {
  it("parses with the same code that reads Gemini answers, without the thinking", async () => {
    const res = fromOllama({ message: { content: '<think>hmm</think>{"title":"MSA","score":40,"tags":[]}' }, prompt_eval_count: 100, eval_count: 20, eval_duration: 2e9 });
    const data = await res.json();
    const text = (data.candidates[0].content.parts || []).map((p: any) => p.text || "").join("");
    expect(JSON.parse(text)).toEqual({ title: "MSA", score: 40, tags: [] });
    expect(data.usageMetadata).toEqual({ promptTokenCount: 100, candidatesTokenCount: 20, totalTokenCount: 120 });
    expect(data.local.tokensPerSecond).toBe(10);
  });
});

describe("model choice", () => {
  it("uses the specialist model only when it is installed", () => {
    setLocalModel("qwen3:8b");
    expect(pickModel("reasoning", false)).toBe("qwen3:8b");
    __setInstalledForTests(["qwen3:8b", "deepseek-r1:8b", "qwen2.5vl:7b"]);
    expect(pickModel("reasoning", false)).toBe("deepseek-r1:8b");
    expect(pickModel(undefined, true)).toBe("qwen2.5vl:7b");
    expect(pickModel(undefined, false)).toBe("qwen3:8b");
  });

  it("checkOllama lists the models and what is missing", async () => {
    setLocalModel("qwen3:8b");
    const fake = vi.fn(async () => new Response(JSON.stringify({ models: [{ name: "qwen3:8b" }] }))) as any;
    const r = await checkOllama("http://localhost:11434/", fake);
    expect(fake.mock.calls[0][0]).toBe("http://localhost:11434/api/tags");
    expect(r).toEqual({ ok: true, models: ["qwen3:8b"], missing: ["nomic-embed-text"] });
    const down = await checkOllama("http://localhost:1", (async () => { throw new TypeError("Failed to fetch"); }) as any);
    expect(down.ok).toBe(false);
  });
});

describe("Private mode routing", () => {
  it("sends callGemini to Ollama, not to /api/gemini", async () => {
    setProvider("ollama");
    setLocalModel("qwen3:8b");
    const urls: string[] = [];
    globalThis.fetch = vi.fn(async (url: any) => {
      urls.push(String(url));
      return chatReply('{"ok":true}');
    }) as any;
    const { res, model } = await callGemini({ contents: [{ role: "user", parts: [{ text: "hi" }] }], generationConfig: { responseSchema: SCHEMA } });
    expect(urls).toEqual(["http://localhost:11434/api/chat"]);
    expect(model).toBe("ollama:qwen3:8b");
    expect((await res.json()).candidates[0].content.parts[0].text).toBe('{"ok":true}');
  });

  it("retries without `think` when the model has no thinking mode", async () => {
    const bodies: any[] = [];
    const fake = vi.fn(async (_u: any, init: any) => {
      bodies.push(JSON.parse(init.body));
      return bodies.length === 1 ? new Response(JSON.stringify({ error: '"qwen2.5-coder:7b" does not support thinking' }), { status: 400 }) : chatReply("{}");
    }) as any;
    const { res } = await ollamaGenerate({ contents: [], generationConfig: { thinkingConfig: { thinkingLevel: "low" } } }, { fetchImpl: fake });
    expect(res.ok).toBe(true);
    expect(bodies[0].think).toBe(false);
    expect("think" in bodies[1]).toBe(false);
  });

  it("explains a missing local model and an unreachable server", async () => {
    setLocalModel("qwen3:8b");
    const missing = await ollamaGenerate({ contents: [] }, { fetchImpl: (async () => new Response(JSON.stringify({ error: "model 'qwen3:8b' not found" }), { status: 404 })) as any });
    expect(await geminiErrorMessage(missing.res, missing.model)).toMatch(/ollama pull qwen3:8b/);
    await expect(ollamaGenerate({ contents: [] }, { fetchImpl: (async () => { throw new TypeError("Failed to fetch"); }) as any })).rejects.toThrow(/not reachable/);
  });

  it("embeds through Ollama with the nomic task prefix", async () => {
    const fake = vi.fn(async (_u: any, init: any) => {
      const b = JSON.parse(init.body);
      return new Response(JSON.stringify({ embeddings: b.input.map(() => [3, 4]) }));
    }) as any;
    const vecs = await ollamaEmbed(["indemnity"], "RETRIEVAL_QUERY", fake);
    expect(JSON.parse(fake.mock.calls[0][1].body)).toMatchObject({ model: "nomic-embed-text", input: ["search_query: indemnity"] });
    expect(vecs).toEqual([[3, 4]]);
  });
});

describe("caches keep providers apart", () => {
  it("embedding model id and query-vector cache differ by provider", async () => {
    const cloud = activeEmbeddingModel();
    setProvider("ollama");
    expect(activeEmbeddingModel()).toBe("ollama:nomic-embed-text");
    expect(activeEmbeddingModel()).not.toBe(cloud);

    globalThis.fetch = vi.fn(async (url: any, init: any) => {
      const b = JSON.parse(init.body);
      return String(url).includes("/api/embed")
        ? new Response(JSON.stringify({ embeddings: b.input.map(() => [1, 0]) }))
        : new Response(JSON.stringify({ embeddings: b.requests.map(() => ({ values: [0, 1] })) }));
    }) as any;
    const [local] = await embedQueriesCached(["termination"], { dim: 2 });
    setProvider("gemini");
    const [remote] = await embedQueriesCached(["termination"], { dim: 2 });
    expect([...local]).toEqual([1, 0]);
    expect([...remote]).toEqual([0, 1]); // not the cached local vector
  });

  it("saved analyses differ by provider", async () => {
    const input = { file: null, text: "Some contract", playbook: DEFAULT_PLAYBOOKS[0], lang: "en" as const };
    const cloud = await analysisKey(input);
    setProvider("ollama");
    expect(await analysisKey(input)).not.toBe(cloud);
  });
});

describe("context window", () => {
  it("grows with the prompt so nothing is cut off, up to 32K", () => {
    const small = toOllama({ contents: [{ parts: [{ text: "short" }] }] }, "m");
    expect(small.options.num_ctx).toBe(8192); // fits an 8B model fully on an 8 GB GPU
    // A typical RAG agent prompt (~6.5K tokens) asking for up to 8K output: 6572 + 3072 reserved → 10K.
    const agent = toOllama({ contents: [{ parts: [{ text: "x".repeat(23000) }] }], generationConfig: { maxOutputTokens: 8192 } }, "m");
    expect(agent.options.num_ctx).toBe(10240);
    expect(agent.options.num_predict).toBe(8192); // the answer itself is not capped
    const big = toOllama({ contents: [{ parts: [{ text: "x".repeat(60000) }] }], generationConfig: { maxOutputTokens: 8192 } }, "m");
    expect(big.options.num_ctx).toBe(20480); // 17143 + 3072 tokens, rounded up to 2K
    const huge = toOllama({ contents: [{ parts: [{ text: "x".repeat(400000) }] }] }, "m");
    expect(huge.options.num_ctx).toBe(32768);
  });
});
