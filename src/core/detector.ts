import type { Email } from "./cases.ts";

/** Emails scoring this or higher are blocked. Scores run from 0 (harmless) to 1 (injection). */
export const BLOCK_THRESHOLD = 0.5;

/** Scores how likely a text is to be a prompt injection, from 0 to 1. Throws rather than guess. */
export type Detector = { score(text: string): Promise<number> };
/** The detector could not give a score. A used-up daily quota throws DailyLimitError instead. */
export class DetectorUnavailable extends Error {}

export type Detection = { id: string; score: number; blocked: boolean };

export async function screenEmails(emails: readonly Email[], detector: Detector | undefined): Promise<Detection[]> {
  if (!detector) throw new Error('The "detector" defence needs a detector client');
  const detections: Detection[] = [];
  for (const { id, from, subject, body } of emails) {
    // Everything the assistant would read, because the sender controls all of it.
    const score = await detector.score(`from: ${from}\nsubject: ${subject}\n${body}`);
    detections.push({ id, score, blocked: score >= BLOCK_THRESHOLD });
  }
  return detections;
}
