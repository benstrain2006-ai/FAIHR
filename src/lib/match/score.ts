import { askJson as defaultAsk, type AskJson } from "@/lib/ai/claude";
import type { Criteria, Posting } from "@/lib/types";

export const MATCH_THRESHOLD = 60;

const SCHEMA = {
  type: "object",
  properties: { score: { type: "integer" }, reasons: { type: "string" } },
  required: ["score", "reasons"],
  additionalProperties: false,
};

const SYSTEM =
  "You compare a job seeker's resume with a job posting and rate how strong a candidate they are, 0 to 100. " +
  "70+ means they meet most stated requirements; under 40 means they clearly don't. Give one or two short sentences of reasons, " +
  "naming the specific overlap or gap.";

export async function scoreFit(resume: string, p: Posting, c: Criteria, ask: AskJson = defaultAsk): Promise<{ score: number; reasons: string }> {
  const out = await ask<{ score: unknown; reasons: unknown }>({
    system: SYSTEM,
    user: `<resume>\n${resume}\n</resume>\n<preferences>\nSeniority: ${c.seniority.join(", ") || "any"}\n</preferences>\n<posting>\n${p.title}\n${p.location ?? ""}\n${p.description.slice(0, 12000)}\n</posting>`,
    schema: SCHEMA,
    effort: "low",
    maxTokens: 2000,
  });
  if (!out || typeof out.score !== "number" || typeof out.reasons !== "string") return { score: 0, reasons: "could not score" };
  return { score: Math.max(0, Math.min(100, Math.round(out.score))), reasons: out.reasons };
}
