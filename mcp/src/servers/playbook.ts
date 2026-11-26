// contractmind-playbook: score a contract against a playbook. Gemini only judges each rule
// (Pass / Partial / Fail / Not Addressed, with a verbatim quote); the 0-100 score is computed
// in code by the same functions the web app uses (src/utils/scoring.ts).

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { DEFAULT_PLAYBOOKS } from "../../../src/data/playbooks";
import { buildScoring, categoriesFrom, riskLevelFor, scoreOf } from "../../../src/utils/scoring";
import { parsePlaybook, playbookProblems } from "../../../src/utils/playbookStore";
import type { Playbook } from "../../../src/types";
import { fail, json, NO_GEMINI, type ServerContext } from "../shared";

/** Contracts longer than this are cut (about 40k tokens) to keep one call within limits. */
export const MAX_CONTRACT_CHARS = 160_000;

const STR = { type: "STRING" };
export const ASSESSMENT_SCHEMA = {
  type: "OBJECT",
  properties: {
    contractTitle: STR,
    ruleAssessments: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          ruleId: STR,
          status: { type: "STRING", enum: ["Pass", "Partial", "Fail", "Not Addressed"] },
          clauseRef: STR,
          evidence: STR,
          explanation: STR,
          recommendation: STR,
        },
        required: ["ruleId", "status", "clauseRef", "evidence", "explanation", "recommendation"],
      },
    },
  },
  required: ["contractTitle", "ruleAssessments"],
};

export function assessmentPrompt(playbook: Playbook, text: string): string {
  const t = playbook.tolerances;
  return `You are the RISK AUDITOR agent of ContractMind. Assess the contract below against the playbook.

=== PLAYBOOK ===
Name: ${playbook.name} (${playbook.stance})
Tolerances: max liability ${t.maxLiabilityMultiplier}x fees; mutual indemnity required: ${t.requireMutualIndemnity}; termination for convenience required: ${t.requireTerminationForConvenience} (${t.convenienceNoticeDays} days notice); data breach notice within ${t.requireDataBreachNoticeHours} hours; payment terms at most Net ${t.paymentTermsMaxDays}.
Rules:
${playbook.rules
  .map(
    (r) =>
      `- ${r.id} [${r.category}] ${r.title} (severity ${r.severity}): Target: "${r.targetStandard}".${r.fallbackAllowed?.trim() ? ` Acceptable fallback: "${r.fallbackAllowed.trim()}".` : ""} Unacceptable: ${r.unacceptableTerms.filter((x) => x.trim()).join(", ") || "none listed"}`
  )
  .join("\n")}

=== TASK ===
For EVERY rule, one item with its exact rule id:
- status: "Pass" (meets the target or an allowed fallback), "Partial" (weaker but not unacceptable), "Fail" (unacceptable terms or clear breach), "Not Addressed" (contract is silent).
- clauseRef: the governing section (e.g. "Section 6.2") or "None".
- evidence: an EXACT verbatim quote from the contract (max 200 characters), or "Not found".
- explanation: one sentence.
- recommendation: for anything but "Pass", what to ask for or what wording to change; "" for "Pass".
Where a tolerance conflicts with a rule's target text, the tolerance wins. Use only the contract text.

=== CONTRACT ===
${text}`;
}

const playbookInput = {
  playbookId: z.string().optional().describe(`Built-in playbook id: ${DEFAULT_PLAYBOOKS.map((p) => p.id).join(", ")}`),
  playbookJson: z.string().max(200_000).optional().describe("A custom playbook exported from the ContractMind Playbooks page (JSON)."),
};

function resolvePlaybook(id?: string, raw?: string): Playbook | string {
  if (raw) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return "playbookJson is not valid JSON.";
    }
    const pb = parsePlaybook(parsed);
    if (!pb) return "playbookJson is not a ContractMind playbook.";
    const problems = playbookProblems(pb);
    return problems.length ? `The playbook is incomplete: ${problems.join(", ")}.` : pb;
  }
  const pb = DEFAULT_PLAYBOOKS.find((p) => p.id === (id || DEFAULT_PLAYBOOKS[0].id));
  return pb ?? `Unknown playbook "${id}". Use list_playbooks.`;
}

export function create(ctx: ServerContext): McpServer {
  const server = new McpServer(
    { name: "contractmind-playbook", version: "0.1.0" },
    { instructions: "Score contracts against ContractMind playbooks. list_playbooks → score_contract (needs Gemini). The score is computed in code from rule weights." }
  );

  server.registerTool(
    "list_playbooks",
    {
      title: "List playbooks",
      description: "The built-in review playbooks (stance, description, number of rules).",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () =>
      json({ playbooks: DEFAULT_PLAYBOOKS.map((p) => ({ id: p.id, name: p.name, stance: p.stance, description: p.description, rules: p.rules.length })) })
  );

  server.registerTool(
    "get_playbook",
    {
      title: "Get playbook",
      description: "A playbook's rules (target standard, fallback, unacceptable terms, severity, weight) and tolerances.",
      inputSchema: { playbookId: z.string() },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ playbookId }) => {
      const pb = DEFAULT_PLAYBOOKS.find((p) => p.id === playbookId);
      return pb ? json(pb) : fail(`Unknown playbook "${playbookId}". Use list_playbooks.`);
    }
  );

  server.registerTool(
    "score_contract",
    {
      title: "Score contract",
      description:
        "Scores contract text against a playbook: every rule gets a status and a verbatim quote (checked against the text), and the 0-100 risk score " +
        "(100 = critical exposure) is computed in code as 100 × Σ(weight × status factor) / Σ weight. Uses the server's Gemini key.",
      inputSchema: { text: z.string().min(80).describe("Full contract text"), ...playbookInput },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ text, playbookId, playbookJson }) => {
      const pb = resolvePlaybook(playbookId, playbookJson);
      if (typeof pb === "string") return fail(pb);
      const gemini = ctx.gemini();
      if (!gemini) return fail(NO_GEMINI);
      const truncated = text.length > MAX_CONTRACT_CHARS;
      const contract = truncated ? text.slice(0, MAX_CONTRACT_CHARS) : text;
      const raw = await gemini.generateJson<{ contractTitle?: string; ruleAssessments?: unknown[] }>(assessmentPrompt(pb, contract), ASSESSMENT_SCHEMA);
      const scoring = buildScoring(raw?.ruleAssessments || [], pb, contract);
      const score = scoreOf(scoring);
      return json({
        contractTitle: raw?.contractTitle || null,
        playbook: { id: pb.id, name: pb.name },
        score,
        riskLevel: riskLevelFor(score),
        method: "100 × Σ(weight × factor) / Σ weight; factors Pass 0, Partial 0.5, Not Addressed 0.6, Fail 1",
        truncated,
        categories: categoriesFrom(scoring),
        rules: scoring.rules.map((r) => ({
          ruleId: r.ruleId,
          title: r.ruleTitle,
          category: r.category,
          status: r.status,
          weight: r.weight,
          pointsLost: Number(r.pointsLost.toFixed(2)),
          clauseRef: r.clauseRef,
          evidence: r.evidence || null,
          quoteFoundInText: r.verified ?? null,
          explanation: r.explanation,
          recommendation: r.recommendation ?? null,
        })),
      });
    }
  );

  return server;
}
