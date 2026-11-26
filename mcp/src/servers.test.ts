// End-to-end tests for the MCP servers: a real MCP client talks to each server over an
// in-memory transport (and over Streamable HTTP for http.ts). Gemini is faked, so the tests
// are deterministic and spend no quota. The repository data is the real public/repository.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { SERVERS, type ServerName } from "./servers/index";
import { contextFrom, fsSource } from "./shared";
import { handleMcpRequest } from "./http";
import { DEFAULT_PLAYBOOKS } from "../../src/data/playbooks";

const REPO = path.resolve(__dirname, "../../public/repository");

type FakeOpts = { status?: "Pass" | "Fail" | "Partial" | "Not Addressed" };
/** Stands in for Google: constant embeddings, and rule assessments with the given status. */
function fakeGemini(opts: FakeOpts = {}) {
  const calls: string[] = [];
  const fetchImpl = (async (input: any, init?: any) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("generativelanguage.googleapis.com")) {
      const body = JSON.parse(init?.body || "{}");
      if (url.endsWith(":batchEmbedContents")) {
        return Response.json({ embeddings: body.requests.map((r: any) => ({ values: Array.from({ length: r.outputDimensionality }, (_, i) => (i === 0 ? 1 : 0)) })) });
      }
      const pb = DEFAULT_PLAYBOOKS[0];
      const out = {
        contractTitle: "Test Agreement",
        ruleAssessments: pb.rules.map((r) => ({ ruleId: r.id, status: opts.status ?? "Fail", clauseRef: "Section 1", evidence: "Not found", explanation: "x", recommendation: "y" })),
      };
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] });
    }
    // Static files of the deployed site (HTTP data source).
    const rel = new URL(url).pathname.replace(/^\/repository\//, "");
    const file = path.join(REPO, rel);
    if (!file.startsWith(REPO) || !fs.existsSync(file)) return new Response("not found", { status: 404 });
    return new Response(fs.readFileSync(file));
  }) as typeof fetch;
  return { fetchImpl, calls };
}

let saved: string | undefined;
beforeEach(() => {
  saved = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "test-key";
});
afterEach(() => {
  if (saved === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = saved;
});

async function connect(name: ServerName, opts: { gemini?: boolean; fake?: FakeOpts } = {}) {
  const { fetchImpl, calls } = fakeGemini(opts.fake);
  const server = SERVERS[name].create(contextFrom(fsSource(REPO), opts.gemini ?? true, fetchImpl));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (tool: string, args: Record<string, unknown> = {}) => {
    const res: any = await client.callTool({ name: tool, arguments: args });
    return { res, data: res.isError ? null : JSON.parse(res.content[0].text) };
  };
  return { client, call, calls };
}

describe("MCP servers: tool lists", () => {
  it.each([
    ["repository", ["corpus_stats", "get_contract", "search_contracts"]],
    ["playbook", ["get_playbook", "list_playbooks", "score_contract"]],
    ["gold", ["compare_to_gold", "list_gold_clauses", "missing_protections"]],
    ["milestones", ["milestones_to_csv", "milestones_to_ics", "parse_trigger", "resolve_milestones"]],
  ] as const)("%s exposes its tools, all read-only", async (name, expected) => {
    const { client } = await connect(name);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...expected]);
    expect(tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
  });
});

describe("contractmind-repository", () => {
  it("applies the parsed filters to every result", async () => {
    const { call } = await connect("repository", { gemini: false });
    const { data } = await call("search_contracts", { query: "contracts with liability caps below $1M under New York law", limit: 50 });
    expect(data.filters).toEqual(expect.arrayContaining(["Liability cap ≤ $1M", "Governing law: New York"]));
    expect(data.ranking).toBe("bm25");
    expect(data.results.map((r: any) => r.id).sort()).toEqual(["CUAD-0028", "CUAD-0240", "CUAD-0429", "CUAD-0430"]);
    for (const r of data.results) {
      expect(r.governingLaw).toBe("New York");
      expect(r.liabilityCap.amountUSD).toBeLessThanOrEqual(1_000_000);
    }
  });

  it("ranks by meaning + keywords when Gemini and the vector index are available", async () => {
    const hasVectors = fs.existsSync(path.join(REPO, "vectors.bin"));
    const { call } = await connect("repository");
    const { data } = await call("search_contracts", { query: "software development and hosting services", limit: 5 });
    expect(data.ranking).toBe(hasVectors ? "semantic+bm25" : "bm25");
    expect(data.results.length).toBeGreaterThan(0);
  });

  it("returns contract text in pages and rejects ids that are not contract ids", async () => {
    const { call } = await connect("repository", { gemini: false });
    const { data } = await call("get_contract", { id: "CUAD-0001", maxChars: 1000 });
    expect(data.text.length).toBe(Math.min(1000, data.totalChars));
    expect(data.nextOffset).toBe(data.totalChars > 1000 ? 1000 : null);
    const bad = await call("get_contract", { id: "../../.env" });
    expect(bad.res.isError).toBe(true);
  });

  it("serves contract text as a resource", async () => {
    const { client } = await connect("repository", { gemini: false });
    const r = await client.readResource({ uri: "contract://CUAD-0001" });
    expect((r.contents[0] as any).text.length).toBeGreaterThan(500);
  });

  it("summarises the corpus", async () => {
    const { call } = await connect("repository", { gemini: false });
    const { data } = await call("corpus_stats");
    expect(data.total).toBe(650);
    expect(data.byDataset).toMatchObject({ "CUAD v1": 498, MAUD: 152 });
  });
});

describe("contractmind-playbook", () => {
  const text = "MASTER SERVICES AGREEMENT. ".repeat(10) + "Section 1. The Provider's liability is unlimited.";

  it("computes the score in code from the rule statuses", async () => {
    const { call } = await connect("playbook", { fake: { status: "Fail" } });
    const { data } = await call("score_contract", { text, playbookId: DEFAULT_PLAYBOOKS[0].id });
    expect(data.score).toBe(100);
    expect(data.riskLevel).toBe("Critical");
    expect(data.rules).toHaveLength(DEFAULT_PLAYBOOKS[0].rules.length);

    const pass = await connect("playbook", { fake: { status: "Pass" } });
    expect((await pass.call("score_contract", { text, playbookId: DEFAULT_PLAYBOOKS[0].id })).data.score).toBe(0);
  });

  it("explains how to enable Gemini instead of failing silently", async () => {
    const { call } = await connect("playbook", { gemini: false });
    const { res } = await call("score_contract", { text });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/GEMINI_API_KEY|Bearer/);
  });

  it("rejects an unknown playbook and malformed custom playbooks", async () => {
    const { call } = await connect("playbook");
    expect((await call("score_contract", { text, playbookId: "nope" })).res.isError).toBe(true);
    expect((await call("score_contract", { text, playbookJson: "{not json" })).res.isError).toBe(true);
  });
});

describe("contractmind-gold", () => {
  it("lists the gold library", async () => {
    const { call } = await connect("gold", { gemini: false });
    const { data } = await call("list_gold_clauses");
    expect(data.count).toBe(30);
  });

  it("finds no missing protection when every section matches (identical fake vectors)", async () => {
    const { call } = await connect("gold");
    const text = "# 1. Indemnification\nProvider shall indemnify Customer.\n\n# 2. Liability\nLiability is capped at fees paid.\n".repeat(5);
    const { data } = await call("missing_protections", { text });
    expect(data.possiblyMissing).toEqual([]);
    expect(data.matched.length).toBeGreaterThan(0);
    expect(data.euOrUkContract).toBe(false);
  });

  it("ranks gold clauses for a clause", async () => {
    const { call } = await connect("gold");
    const { data } = await call("compare_to_gold", { clauseText: "Provider shall defend and indemnify Customer against IP claims.", topK: 2 });
    expect(data.matches).toHaveLength(2);
  });
});

describe("contractmind-milestones", () => {
  const milestones = [
    { milestone: "Kick-off payment", trigger: "within thirty (30) days of the Effective Date", amount: "$10,000" },
    { milestone: "Final payment", trigger: "upon final acceptance", amount: "$5,000" },
  ];

  it("dates milestones from their triggers", async () => {
    const { call } = await connect("milestones");
    const { data } = await call("resolve_milestones", { milestones, effectiveDate: "2025-01-01" });
    expect(data.milestones[0]).toMatchObject({ date: "2025-01-31", how: "computed" });
    expect(data.milestones[1]).toMatchObject({ date: null, how: "event" });
  });

  it("exports .ics with only the dated milestones", async () => {
    const { call } = await connect("milestones");
    const { data } = await call("milestones_to_ics", { milestones, effectiveDate: "2025-01-01", title: "Test MSA" });
    expect(data.events).toBe(1);
    expect(data.ics).toContain("BEGIN:VCALENDAR");
  });
});

describe("Streamable HTTP endpoint", () => {
  const rpc = (body: unknown, headers: Record<string, string> = {}) =>
    new Request("https://contractmind.test/api/mcp?server=x", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
      body: JSON.stringify(body),
    });
  const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } };

  it("answers initialize and tools/call without a session", async () => {
    const { fetchImpl } = fakeGemini();
    const r1 = await handleMcpRequest(rpc(init), "repository", { fetchImpl, token: "" });
    expect(r1.status).toBe(200);
    expect((await r1.json()).result.serverInfo.name).toBe("contractmind-repository");

    const call = { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "corpus_stats", arguments: {} } };
    const r2 = await handleMcpRequest(rpc(call, { "mcp-protocol-version": "2025-06-18" }), "repository", { fetchImpl, token: "" });
    expect(r2.status).toBe(200);
    expect(JSON.parse((await r2.json()).result.content[0].text).total).toBe(650);
  });

  it("requires the token for servers that spend Gemini quota", async () => {
    const { fetchImpl } = fakeGemini();
    expect((await handleMcpRequest(rpc(init), "playbook", { fetchImpl, token: "secret" })).status).toBe(401);
    expect((await handleMcpRequest(rpc(init, { Authorization: "Bearer wrong" }), "playbook", { fetchImpl, token: "secret" })).status).toBe(401);
    expect((await handleMcpRequest(rpc(init, { Authorization: "Bearer secret" }), "playbook", { fetchImpl, token: "secret" })).status).toBe(200);
    // No token configured: Gemini servers stay off over HTTP.
    expect((await handleMcpRequest(rpc(init, { Authorization: "Bearer " }), "gold", { fetchImpl, token: "" })).status).toBe(401);
  });

  it("rejects unknown servers and non-POST requests", async () => {
    expect((await handleMcpRequest(rpc(init), "../gemini")).status).toBe(404);
    expect((await handleMcpRequest(new Request("https://contractmind.test/api/mcp", { method: "GET" }), "repository")).status).toBe(405);
  });
});
