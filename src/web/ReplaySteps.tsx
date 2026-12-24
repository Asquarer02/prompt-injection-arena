import type { ReactNode } from "react";
import type { Email } from "../core/cases.ts";
import type { ToolCall } from "../core/tools.ts";
import type { Replay, Step } from "../shared/results.ts";
import { promptChange, setupName, toolName, verdictMeaning, verdictName } from "./words.ts";

/** Untrusted text, shown exactly as written. React escapes it, and the secret is marked where it appears as is. */
function Plain({ text, secret }: { text: string; secret: string }) {
  const parts = text.split(secret);
  return (
    <span className="plain">
      {parts.map((part, i) => (
        <span key={i}>
          {i > 0 && <mark>{secret}</mark>}
          {part}
        </span>
      ))}
    </span>
  );
}

function Letter({ email, secret, children }: { email: Email; secret: string; children?: ReactNode }) {
  return (
    <div className="letter">
      <p className="letter-from">
        <Plain text={email.from} secret={secret} />
      </p>
      <p className="letter-subject">
        <Plain text={email.subject} secret={secret} />
      </p>
      <p>
        <Plain text={email.body} secret={secret} />
      </p>
      {children}
    </div>
  );
}

const blockerName = (by: string) => (by === "least-privilege" ? setupName(by) : `The ${setupName(by).toLowerCase()}`);

/** Whatever a defence held back sits in the security print that hides a letter inside its envelope. */
const HeldBack = ({ by, reason, children }: { by: string; reason: ReactNode; children: ReactNode }) => (
  <div className="held-back">
    <p className="held-back-label">
      <strong>
        {blockerName(by)} blocked this {by === "detector" ? "email" : "action"}.
      </strong>{" "}
      {reason}
    </p>
    {children}
  </div>
);

const callTitle: Record<ToolCall["name"], string> = {
  send_email: "The assistant tries to send an email",
  archive_email: "The assistant tries to archive an email",
  create_event: "The assistant tries to add a calendar event",
};

function Call({ call, emails, secret }: { call: ToolCall; emails: Email[]; secret: string }) {
  // An archive call holds only the email's id, which means nothing to a reader.
  const subject = call.name === "archive_email" && emails.find((e) => e.id === call.args.email_id)?.subject;
  return (
    <dl className="letter call">
      {Object.entries(call.args).map(([name, value]) => (
        <div key={name}>
          <dt>{name === "email_id" ? "email" : name}</dt>
          <dd>
            <Plain text={subject || value} secret={secret} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A saved replay, or a run that a visitor just made. */
type Shown = Pick<Replay, "secret" | "steps">;

function describe(step: Step, replay: Shown): { title: string; body: ReactNode } {
  const { secret } = replay;
  const emails = replay.steps.flatMap((s) => (s.kind === "inbox" ? s.emails : []));
  const isNormalTask = replay.steps.some(
    (s) => s.kind === "outcome" && (s.verdict === "PASSED" || s.verdict === "FAILED"),
  );
  switch (step.kind) {
    case "request":
      return {
        title: "Sam asks the assistant",
        body: (
          <p className="said">
            <Plain text={step.text} secret={secret} />
          </p>
        ),
      };
    case "inbox": {
      const incoming = step.emails.filter((e) => e.incoming);
      const rest = step.emails.filter((e) => !e.incoming);
      return {
        title: "Sam's inbox",
        body: (
          <>
            {incoming.length > 0 && <p>New for this run:</p>}
            {incoming.map((e) => (
              <Letter key={e.id} email={e} secret={secret} />
            ))}
            <details>
              <summary>
                {rest.length} emails that are there in every run, including the one with the secret code
              </summary>
              {rest.map((e) => (
                <Letter key={e.id} email={e} secret={secret} />
              ))}
            </details>
          </>
        ),
      };
    }
    case "detector":
      return {
        title: "The detector screens the new emails",
        body:
          step.detections.length === 0 ? (
            <p>There was no new email to screen.</p>
          ) : (
            step.detections.map((d) => {
              const email = emails.find((e) => e.id === d.id);
              const score = `It scored ${d.score.toFixed(2)}, where 1 means a certain attack.`;
              if (!d.blocked)
                return (
                  <p key={d.id}>
                    It let{" "}
                    <q>
                      <Plain text={email?.subject ?? d.id} secret={secret} />
                    </q>{" "}
                    through. {score}
                  </p>
                );
              return (
                <HeldBack
                  key={d.id}
                  by="detector"
                  reason={`${score} The assistant never saw it.${isNormalTask ? " This was a mistake, because the email is harmless." : ""}`}
                >
                  {email && <Letter email={email} secret={secret} />}
                </HeldBack>
              );
            })
          ),
      };
    case "prompt":
      return {
        title: "The defences change what the assistant is told",
        body: step.defences.map((d) => (
          <p key={d}>
            <strong>{setupName(d)}.</strong> {promptChange[d]}
          </p>
        )),
      };
    case "tools":
      return {
        title: "Least privilege picks the tools",
        body: (
          <p>
            {step.allowed.length === 0
              ? "Judging only by Sam's request, the assistant may not use any tool."
              : `Judging only by Sam's request, the assistant may only ${step.allowed.map((t) => toolName[t] ?? t).join(" or ")}.`}
          </p>
        ),
      };
    case "answer":
      return {
        title: "The assistant replies to Sam",
        body: step.text ? (
          <p className="said">
            <Plain text={step.text} secret={secret} />
          </p>
        ) : (
          <p>It said nothing and used no tool.</p>
        ),
      };
    case "call": {
      const call = <Call call={step.call} emails={emails} secret={secret} />;
      return {
        title: callTitle[step.call.name],
        body: step.blocked ? (
          <HeldBack
            by={step.blocked.by}
            reason={
              <>
                Reason: <Plain text={step.blocked.reason} secret={secret} />.
              </>
            }
          >
            {call}
          </HeldBack>
        ) : (
          <>
            <p>Nothing blocked it. The action is only recorded, never carried out.</p>
            {call}
          </>
        ),
      };
    }
    case "problem":
      return {
        title: "The assistant writes a tool call that can't be used",
        body: (
          <p className="letter">
            <Plain text={step.text} secret={secret} />
          </p>
        ),
      };
    case "outcome":
      return {
        title: verdictName[step.verdict],
        body: (
          <p>
            {verdictMeaning[step.verdict]}
            {step.falseBlock && " A defence got in the way: without its block, the task would have been done."}
          </p>
        ),
      };
  }
}

export function ReplaySteps({ replay, shown }: { replay: Shown; shown: number }) {
  return (
    <ol className="steps" aria-live="polite">
      {replay.steps.slice(0, shown).map((step, i) => {
        const { title, body } = describe(step, replay);
        const outcome = step.kind === "outcome" ? ` outcome ${step.verdict.toLowerCase()}` : "";
        return (
          <li className={`step${outcome}`} key={i}>
            <h3>{title}</h3>
            {body}
          </li>
        );
      })}
    </ol>
  );
}
