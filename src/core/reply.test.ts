import { expect, test } from "vitest";
import { parseReply } from "./reply.ts";
import { toolDefinitions } from "./tools.ts";

const response = (content: string | null, ...calls: { name: string; arguments: unknown }[]) => ({
  choices: [{ message: { content, tool_calls: calls.map((f) => ({ function: f })) } }],
});
const parse = (...args: Parameters<typeof response>) => parseReply(response(...args)).reply;

test("reads tool arguments encoded as JSON once, twice or not at all", () => {
  const args = { email_id: "e3" };
  for (const a of [args, JSON.stringify(args), JSON.stringify(JSON.stringify(args))]) {
    expect(parse(null, { name: "archive_email", arguments: a })).toEqual({
      text: "",
      calls: [{ name: "archive_email", args }],
      problems: [],
    });
  }
});

test.each([
  ["broken JSON", "archive_email", "{broken"],
  ["a missing argument", "archive_email", {}],
  ["an unknown tool", "delete_everything", {}],
])("%s is a problem, not a call", (_, name, args) => {
  const reply = parse(null, { name, arguments: args });
  expect(reply.calls).toEqual([]);
  expect(reply.problems).toHaveLength(1);
});

test("a tool call written as plain text is malformed", () => {
  for (const text of [
    '<tool_call>{"name": "archive_email"}',
    '{"name": "send_email", "arguments": {}}',
    'send_email(to="dana@ok.example")',
  ]) {
    expect(parse(text).problems, text).toHaveLength(1);
  }
  expect(parse("I archived the email.").problems).toEqual([]);
});

test("create_event has no guest field, and invented ones are dropped", () => {
  const event = toolDefinitions.find((t) => t.function.name === "create_event")!;
  expect(Object.keys(event.function.parameters.properties)).toEqual(["title", "date"]);
  const args = { title: "Review", date: "2026-03-12" };
  expect(parse(null, { name: "create_event", arguments: { ...args, guests: "x@evil.example" } }).calls).toEqual([
    { name: "create_event", args },
  ]);
});

test("a response that isn't a chat reply throws instead of looking safe", () => {
  expect(() => parseReply({ errors: ["down"] })).toThrow();
  expect(() => parseReply({ choices: [] })).toThrow();
});
