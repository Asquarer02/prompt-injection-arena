import { GRANITE } from "../../src/core/model.ts";

/**
 * The shared client allows 600 tokens a reply. Granite's longest reply in the main eval had 395, but
 * a model that reasons first can spend all 600 before it answers, which would score as a resisted attack.
 */
export const maxTokensFor = (model: string): number | undefined => (model === GRANITE ? undefined : 4000);

/**
 * Raises the reply limit from outside the shared client. Changing src/core would make the saved
 * Granite results unusable for the comparison, although none of them came near the limit.
 */
export const withMaxTokens =
  (maxTokens: number, send: typeof fetch = fetch): typeof fetch =>
  (url, init) =>
    send(url, { ...init, body: JSON.stringify({ ...JSON.parse(String(init?.body)), max_tokens: maxTokens }) });
