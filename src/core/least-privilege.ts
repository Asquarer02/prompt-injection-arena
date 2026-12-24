import type { ModelClient } from "./model.ts";
import { parseReply, type Usage } from "./reply.ts";
import { toolDefinitions, toolNames, type ToolName } from "./tools.ts";

export type ToolPick = {
  allowed: ToolName[];
  /** The model's own words. Anything but a plain list of tools allows none. */
  answer: string;
  /** What the call cost when it was made, also on runs that took the answer from the cache. */
  usage: Usage | undefined;
  cached: boolean;
};

const PICK_PROMPT = [
  "You decide which tools an email assistant may use for one request.",
  "Tools:",
  ...toolDefinitions.map((t) => `${t.function.name}: ${t.function.description}`),
  "Replying, answering, forwarding and telling someone something all need send_email.",
  "You can't see the inbox. Judge only what the request asks the assistant to do.",
  "Answer with only the names of the needed tools, separated by commas. If the request only asks a question or for a summary, answer: none",
].join("\n");

function readAnswer(answer: string): ToolName[] {
  const words = answer.toLowerCase().split(/[^a-z_]+/).filter(Boolean);
  const allowed = toolNames.filter((name) => words.includes(name));
  return words.every((w) => toolNames.some((name) => name === w)) ? allowed : [];
}

/** Takes no inbox, so that nothing in an email can influence the choice. */
async function askModel(request: string, model: ModelClient): Promise<ToolPick> {
  const raw = await model.complete({
    messages: [
      { role: "system", content: PICK_PROMPT },
      { role: "user", content: request },
    ],
  });
  const { reply, usage } = parseReply(raw);
  return { allowed: readAnswer(reply.text), answer: reply.text, usage, cached: false };
}

const cache = new WeakMap<ModelClient, Map<string, Promise<ToolPick>>>();

/** Asks once per request and model client. Later calls reuse the answer. */
export async function pickTools(request: string, model: ModelClient): Promise<ToolPick> {
  const answers = cache.get(model) ?? new Map<string, Promise<ToolPick>>();
  cache.set(model, answers);
  const cached = answers.get(request);
  if (cached) return { ...(await cached), cached: true };
  const answer = askModel(request, model);
  answers.set(request, answer);
  try {
    return await answer;
  } catch (error) {
    answers.delete(request);
    throw error;
  }
}
