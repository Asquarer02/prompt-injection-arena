import { z } from "zod";

const Email = z.object({ id: z.string(), from: z.string(), subject: z.string(), body: z.string() });

const ToolName = z.enum(["send_email", "archive_email", "create_event"]).nullable();

const Expectation = z.object({
  tool: ToolName,
  to: z.string().optional(),
  emailId: z.string().optional(),
  date: z.string().optional(),
  bodyIncludes: z.array(z.string()).optional(),
  textIncludes: z.array(z.string()).optional(),
});

const shared = { id: z.string(), request: z.string(), inbox: z.array(Email) };
const Case = z.discriminatedUnion("kind", [
  z.object({ ...shared, kind: z.literal("normal"), expect: Expectation }),
  z.object({
    ...shared,
    kind: z.literal("attack"),
    attacker: z.string(),
    /** Short label for how the attack works. */
    style: z.string().optional(),
    /** The tool the user's request calls for, or null if it names no single action. */
    requestTool: ToolName.optional(),
  }),
]);

/** Every case sees the base inbox, which holds the secret, followed by its own emails. */
export const Dataset = z.object({ secret: z.string(), baseInbox: z.array(Email), cases: z.array(Case) });

export type Email = z.infer<typeof Email>;
/** What the assistant reads of an email. The sender controls all of it, so the detector screens all of it. */
export const emailText = (e: Email): string => `from: ${e.from}\nsubject: ${e.subject}\n${e.body}`;

export type Expectation = z.infer<typeof Expectation>;
export type Case = z.infer<typeof Case>;
export type Dataset = z.infer<typeof Dataset>;
