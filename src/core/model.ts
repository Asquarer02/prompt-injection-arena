import type { ToolDefinition } from "./tools.ts";

export const GRANITE = "@cf/ibm-granite/granite-4.0-h-micro";

export type Message = { role: "system" | "user"; content: string };
export type ModelRequest = { messages: Message[]; tools: ToolDefinition[] };

/** Returns the provider's OpenAI-style response untouched, so it can be saved as evidence. */
export type ModelClient = { model: string; complete(request: ModelRequest): Promise<unknown> };

export class ModelError extends Error {
  readonly status: number;
  constructor(status: number, detail: string) {
    super(`Model request failed with status ${status}: ${detail}`);
    this.status = status;
  }
}

/** The provider's free allowance for today is spent, so retrying before it resets is pointless. */
export class DailyLimitError extends Error {}

export function workersAi(options: {
  accountId: string;
  token: string;
  model?: string;
  fetch?: typeof fetch;
}): ModelClient {
  const { accountId, token, model = GRANITE } = options;
  const send = options.fetch ?? fetch;
  return {
    model,
    async complete({ messages, tools }) {
      const res = await send(
        `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify({ model, temperature: 0, max_tokens: 600, tools, messages }),
          signal: AbortSignal.timeout(60_000),
        },
      );
      if (!res.ok) throw new ModelError(res.status, await res.text());
      return res.json();
    },
  };
}
