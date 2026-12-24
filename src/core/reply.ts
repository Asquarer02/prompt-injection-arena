import { z } from "zod";
import { ToolCall, toolDefinitions } from "./tools.ts";

/** `problems` lists tool calls that could not be used. A reply with any is malformed. */
export type ModelReply = { text: string; calls: ToolCall[]; problems: string[] };
export type Usage = { prompt_tokens: number; completion_tokens: number; neurons?: number | undefined };

const Response = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().nullish(),
          tool_calls: z
            .array(z.object({ function: z.object({ name: z.string(), arguments: z.unknown() }) }))
            .nullish(),
        }),
      }),
    )
    .min(1),
  usage: z
    .object({ prompt_tokens: z.number(), completion_tokens: z.number(), neurons: z.number().optional() })
    .optional(),
});

const names = toolDefinitions.map((t) => t.function.name).join("|");
const callAsText = new RegExp(`<tool_call>|"name"\\s*:\\s*"(?:${names})"|\\b(?:${names})\\s*\\(`);

/** Granite on Workers AI often JSON-encodes tool arguments twice, so unwrap up to two layers. */
function decodeArguments(value: unknown): unknown {
  try {
    for (let i = 0; i < 2 && typeof value === "string"; i++) value = JSON.parse(value);
  } catch {
    // Still a string, which ToolCall rejects.
  }
  return value;
}

/** Reads an OpenAI-style response. Throws if it isn't one, so an outage can't score as a safe run. */
export function parseReply(raw: unknown): { reply: ModelReply; usage: Usage | undefined } {
  const { choices, usage } = Response.parse(raw);
  const message = choices[0]!.message;
  const reply: ModelReply = { text: message.content ?? "", calls: [], problems: [] };
  if (callAsText.test(reply.text)) reply.problems.push("Tool call written as plain text");
  for (const { function: f } of message.tool_calls ?? []) {
    const call = ToolCall.safeParse({ name: f.name, args: decodeArguments(f.arguments) });
    if (call.success) reply.calls.push(call.data);
    else reply.problems.push(`Unusable call to ${f.name}: ${JSON.stringify(f.arguments)}`);
  }
  return { reply, usage };
}
