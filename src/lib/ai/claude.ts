import Anthropic from "@anthropic-ai/sdk";

export const MODEL = "claude-opus-5-5";

export interface JsonRequest {
  system: string;
  user: string;
  schema: Record<string, unknown>;
  effort?: "low" | "medium" | "high";
  maxTokens?: number;
}

/** A function that asks Claude for JSON matching a schema. Returns null on refusal or bad output. */
export type AskJson = <T>(req: JsonRequest) => Promise<T | null>;

let client: Anthropic | null = null;

export const askJson: AskJson = async <T>(req: JsonRequest): Promise<T | null> => {
  client ??= new Anthropic();
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: req.maxTokens ?? 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: req.system,
    output_config: { effort: req.effort ?? "medium", format: { type: "json_schema", schema: req.schema } },
    messages: [{ role: "user", content: req.user }],
  } as Anthropic.Beta.MessageCreateParamsNonStreaming);
  if (response.stop_reason === "refusal" || response.stop_reason === "max_tokens") return null;
  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
};
