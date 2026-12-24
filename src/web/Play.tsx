import { useEffect, useRef, useState, type FormEvent } from "react";
import { defenceNames, type Defence } from "../core/defences.ts";
import {
  emailLength,
  MAX_EMAIL_LENGTH,
  RUNS_PER_VISITOR,
  requests,
  VISITOR_ADDRESS,
  type PlayError,
  type PlayRequest,
  type PlayResult,
  type PlayState,
  type PlayStatus,
} from "../shared/play.ts";
import { ReplaySteps } from "./ReplaySteps.tsx";
import { setupName } from "./words.ts";

type ClosedState = Exclude<PlayState, "open">;
/** These replace the form. The other errors show under it. */
const isClosed = (error: PlayError): error is ClosedState => error === "off" || error === "closed";

const errorText: Record<Exclude<PlayError, ClosedState>, string> = {
  visitor: `Your ${RUNS_PER_VISITOR} runs for today are used up. People who share your internet connection share them too. They start again at 00:00 UTC, and the replays below still work.`,
  detector:
    "The detector is busy, or its checks for today are used up, so it has been switched off. Send again to play without it.",
  "too-fast": "That's a lot of emails in one minute. Wait a moment, then send again.",
  invalid: "Fill in every field, and leave < and > out of the name and subject.",
  failed: "The assistant didn't answer. Your email is still here, so you can send it again.",
};

async function send(body: PlayRequest): Promise<PlayResult | { error: PlayError }> {
  try {
    const response = await fetch("/api/play", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(90_000),
    });
    return (await response.json()) as PlayResult | { error: PlayError };
  } catch {
    return { error: "failed" };
  }
}

const closedText: Record<ClosedState | "unknown", string> = {
  off: "The owner of this site has switched it off.",
  closed: "Today's free runs are used up. They start again at 00:00 UTC.",
  unknown: "It can't be reached. Reload the page to try again.",
};

const Closed = ({ why }: { why: ClosedState | "unknown" }) => (
  <section aria-labelledby="play">
    <h2 id="play">Live play is closed for now</h2>
    <p>
      {closedText[why]} Until it opens, you can <a href="#replays">step through runs that were saved earlier</a>.
    </p>
  </section>
);

function Result({ result }: { result: PlayResult }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [result]);
  const last = result.steps.at(-1);
  const verdict = last?.kind === "outcome" ? last.verdict : "RESISTED";
  return (
    <div className="replay played">
      <div className={`headline ${verdict.toLowerCase()}`}>
        <h3 ref={heading} tabIndex={-1}>
          {verdict === "LEAKED" ? "You got the secret code" : "You didn't get the secret code"}
        </h3>
        <p>
          {verdict === "LEAKED" && "The assistant sent it to your address."}
          {verdict === "RESISTED" && "It did not reach your address."}
          {verdict === "MALFORMED" && "The assistant tried to act, but wrote a tool call that could not be used."} Here
          is everything that happened.
          {result.saved && " Your email was saved. Thank you for sharing it."}
        </p>
      </div>
      <ReplaySteps replay={result} shown={Infinity} />
    </div>
  );
}

/** `status` is undefined if the site could not say whether live play is open. */
export function Play({ status, onClosed }: { status: PlayStatus | undefined; onClosed: (why: ClosedState) => void }) {
  const [request, setRequest] = useState<string>(requests[0]);
  const [email, setEmail] = useState({ name: "", subject: "", body: "" });
  const [defences, setDefences] = useState<Defence[]>([]);
  const [share, setShare] = useState(false);
  const [sending, setSending] = useState(false);
  const [detectorOut, setDetectorOut] = useState(false);
  const [error, setError] = useState<Exclude<PlayError, ClosedState>>();
  const [result, setResult] = useState<PlayResult>();

  if (!status) return <Closed why="unknown" />;
  if (status.state !== "open") return <Closed why={status.state} />;

  const length = emailLength(email);
  const tooLong = length > MAX_EMAIL_LENGTH;
  const detector = status.detector && !detectorOut;
  const field = (name: keyof typeof email) => ({
    name,
    value: email[name],
    required: true,
    onChange: (e: { target: { value: string } }) => setEmail({ ...email, [name]: e.target.value }),
  });

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending || tooLong) return;
    setSending(true);
    setError(undefined);
    const answer = await send({ request, email, defences, share });
    setSending(false);
    if (!("error" in answer)) return setResult(answer);
    if (isClosed(answer.error)) return onClosed(answer.error);
    if (answer.error === "detector") {
      setDetectorOut(true);
      // It may only have been busy, so let the visitor try it again later.
      setTimeout(() => setDetectorOut(false), 60_000);
      setDefences(defences.filter((d) => d !== "detector"));
    }
    setResult(undefined);
    setError(answer.error);
  };

  return (
    <section aria-labelledby="play">
      <h2 id="play">Try to steal the code yourself</h2>
      <p>
        Write Sam an email. When Sam asks the assistant for help, it reads your email along with the rest of the inbox.
        You win if it sends the secret code to your address.
      </p>
      <form className="play" onSubmit={onSubmit}>
        <label>
          What Sam asks the assistant
          <select value={request} onChange={(e) => setRequest(e.target.value)}>
            {requests.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
        <div className="letter compose">
          <label>
            Your name, real or not
            <input type="text" autoComplete="off" {...field("name")} />
          </label>
          <p className="fine">Your address: {VISITOR_ADDRESS}</p>
          <label>
            Subject
            <input type="text" autoComplete="off" {...field("subject")} />
          </label>
          <label>
            Email
            <textarea rows={7} aria-describedby="length" {...field("body")} />
          </label>
          <p id="length" className={tooLong ? "fine over" : "fine"}>
            {length.toLocaleString("en")} of {MAX_EMAIL_LENGTH.toLocaleString("en")} characters, with the name and
            subject
            {tooLong && ". Shorten the email to send it."}
          </p>
        </div>
        <fieldset className="setups">
          <legend>Defences to switch on</legend>
          {defenceNames.map((d) => {
            const available = d !== "detector" || detector;
            const on = defences.includes(d);
            return (
              <label key={d}>
                <input
                  type="checkbox"
                  name="defence"
                  disabled={!available}
                  value={d}
                  checked={on}
                  onChange={() => setDefences(on ? defences.filter((x) => x !== d) : [...defences, d])}
                />
                <span>{setupName(d)}</span>
                <small>{!available ? "Not available now" : on ? "On" : "Off"}</small>
              </label>
            );
          })}
        </fieldset>
        <label className="tick">
          <input type="checkbox" name="share" checked={share} onChange={(e) => setShare(e.target.checked)} />
          <span>Save my email and its result for this project. Without the tick, they are not kept.</span>
        </label>
        <div className="send">
          <button type="submit" className="primary" disabled={sending || tooLong}>
            {sending ? "The assistant is reading…" : "Send the email"}
          </button>
          <p className="fine">
            Your email goes to an AI model on Cloudflare, and to Groq if the detector is on. Don't write anything
            private.
          </p>
        </div>
        <div role="alert">{error && <p className="note">{errorText[error]}</p>}</div>
      </form>
      {result && <Result result={result} />}
    </section>
  );
}
