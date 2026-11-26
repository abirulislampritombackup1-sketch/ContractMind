import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ServerContext } from "../shared";
import * as repository from "./repository";
import * as playbook from "./playbook";
import * as gold from "./gold";
import * as milestones from "./milestones";

export const SERVERS = {
  repository: { create: repository.create, usesGemini: false },
  playbook: { create: playbook.create, usesGemini: true },
  gold: { create: gold.create, usesGemini: true },
  milestones: { create: milestones.create, usesGemini: false },
} satisfies Record<string, { create: (ctx: ServerContext) => McpServer; usesGemini: boolean }>;

export type ServerName = keyof typeof SERVERS;
export const isServerName = (s: string): s is ServerName => Object.prototype.hasOwnProperty.call(SERVERS, s);
