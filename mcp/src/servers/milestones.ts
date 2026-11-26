// contractmind-milestones: turn payment milestones into dated calendar entries, .ics and CSV,
// with the web app's own date logic (src/utils/milestoneCalendar.ts). No AI, no network.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { parseRelativeTrigger, resolveMilestoneDates, toCsv, toIcs } from "../../../src/utils/milestoneCalendar";
import type { PaymentMilestone } from "../../../src/types";
import { json, type ServerContext } from "../shared";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

const milestoneSchema = z.object({
  milestone: z.string().min(1),
  trigger: z.string().default(""),
  amount: z.string().default(""),
  deliverable: z.string().default(""),
  responsibleParty: z.string().default(""),
  phase: z.string().optional(),
  dueDate: z.string().regex(ISO).optional().describe("YYYY-MM-DD when the contract states a date"),
  offsetDays: z.number().int().min(0).max(3650).optional(),
  offsetFrom: z.enum(["effective_date", "previous_milestone", "acceptance", "invoice", "other"]).optional(),
});
type MilestoneInput = z.infer<typeof milestoneSchema>;

const listInput = {
  milestones: z.array(milestoneSchema).min(1).max(200),
  effectiveDate: z.string().regex(ISO).optional().describe("Contract effective date, YYYY-MM-DD"),
};

export const toMilestones = (list: MilestoneInput[]): PaymentMilestone[] =>
  list.map((m, i) => ({
    id: `M-${i + 1}`,
    status: "Pending",
    ...m,
  }));

export function create(_ctx: ServerContext): McpServer {
  const server = new McpServer(
    { name: "contractmind-milestones", version: "0.1.0" },
    { instructions: "Date payment milestones from their triggers and export them as a calendar (.ics) or CSV." }
  );

  server.registerTool(
    "parse_trigger",
    {
      title: "Parse a milestone trigger",
      description: 'Reads relative timing from trigger text, e.g. "within thirty (30) days of the Effective Date" → 30 days after the effective date. Business days, weeks and months are understood.',
      inputSchema: { text: z.string().min(1).max(2000) },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ text }) => json({ text, parsed: parseRelativeTrigger(text) })
  );

  server.registerTool(
    "resolve_milestones",
    {
      title: "Date milestones",
      description: "Gives each milestone a date: a stated date, N days after the effective date or the previous milestone, or trigger text. Event-based triggers are returned as depending on an event.",
      inputSchema: listInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ milestones, effectiveDate }) =>
      json({
        effectiveDate: effectiveDate ?? null,
        milestones: resolveMilestoneDates(toMilestones(milestones), effectiveDate).map((r) => ({
          milestone: r.m.milestone,
          amount: r.m.amount,
          responsibleParty: r.m.responsibleParty,
          date: r.date ?? null,
          how: r.how,
          basis: r.basis,
        })),
      })
  );

  server.registerTool(
    "milestones_to_ics",
    {
      title: "Export milestones as .ics",
      description: "An iCalendar file (all-day events, 7-day reminder) for the milestones that have a date. Calculated dates are marked as such.",
      inputSchema: { ...listInput, title: z.string().min(1).max(200).describe("Contract title, used in event names") },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ milestones, effectiveDate, title }) => {
      const resolved = resolveMilestoneDates(toMilestones(milestones), effectiveDate);
      return json({ filename: `${title.replace(/[^\w-]+/g, "_").slice(0, 60)}-milestones.ics`, events: resolved.filter((r) => r.date).length, ics: toIcs(resolved, title) });
    }
  );

  server.registerTool(
    "milestones_to_csv",
    {
      title: "Export milestones as CSV",
      description: "UTF-8 CSV of the dated milestones (opens in Excel).",
      inputSchema: listInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ milestones, effectiveDate }) => json({ csv: toCsv(resolveMilestoneDates(toMilestones(milestones), effectiveDate)) })
  );

  return server;
}
