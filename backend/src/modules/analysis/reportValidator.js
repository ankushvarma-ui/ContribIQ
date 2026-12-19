import { z } from "zod";

const ids = z.array(z.string().regex(/^E\d{1,3}$/)).max(10);
const text = (n) => z.string().trim().min(1).max(n);

const reportSchema = z
  .object({
    summary: text(2000),
    reported_behaviour: z.string().max(1500).nullable(),
    expected_behaviour: z.string().max(1500).nullable(),
    claims: z
      .array(
        z
          .object({
            text: text(800),
            state: z.enum([
              "source_confirmed",
              "unverified_hypothesis",
              "insufficient_evidence",
            ]),
            evidence_ids: ids,
            location: z
              .object({
                evidence_id: z.string(),
                line: z.number().int().positive(),
              })
              .strict()
              .nullable()
              .optional(),
          })
          .strict(),
      )
      .max(20),
    investigation_steps: z
      .array(z.object({ text: text(600), evidence_ids: ids }).strict())
      .max(15),
    learning_requirements: z.array(text(200)).max(10),
    clarification_questions: z.array(text(400)).max(10),
  })
  .strict();

export const responseSchema = z
  .object({ provider: z.string().max(80), report: reportSchema })
  .strict();

const SOURCE_KINDS = new Set([
  "source_snippet",
  "file_reference",
  "contributing_doc",
]);
const PATH_RE =
  /(?<![\w/.-])((?:[\w@.-]+\/)+[\w.-]+\.(?:js|mjs|cjs|jsx|ts|tsx|json|md|css|html))(?![\w])/g;

/**
 * Validate an AI response against the evidence that was actually supplied.
 * Returns { ok: true, report, provider } or { ok: false, reason }. Any violation rejects the whole report:
 * a valid reference shows where a claim points, never that the claim is correct.
 */
export function validateAiResponse(raw, evidence) {
  const parsed = responseSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: "Malformed AI response" };
  const { report, provider } = parsed.data;
  const byKey = new Map(evidence.map((e) => [e.evidence_key, e]));
  const knownPaths = new Set(evidence.filter((e) => e.path).map((e) => e.path));
  const issueText = evidence
    .filter((e) => !e.path)
    .map((e) => e.excerpt)
    .join("\n");

  for (const c of report.claims) {
    if (c.evidence_ids.some((id) => !byKey.has(id)))
      return {
        ok: false,
        reason: "Claim cites evidence that was not supplied",
      };
    if (c.state !== "insufficient_evidence" && c.evidence_ids.length === 0)
      return { ok: false, reason: "Technical claim has no evidence reference" };
    // Issue text is the reporter's (or an attacker's) words; only repository content can confirm a fact.
    if (
      c.state === "source_confirmed" &&
      !c.evidence_ids.some((id) => SOURCE_KINDS.has(byKey.get(id).kind))
    ) {
      return {
        ok: false,
        reason: "Source-confirmed claim cites no repository source evidence",
      };
    }
    if (c.location) {
      const e = byKey.get(c.location.evidence_id);
      if (!e || !c.evidence_ids.includes(c.location.evidence_id))
        return { ok: false, reason: "Location cites unsupplied evidence" };
      if (
        e.line_start == null ||
        c.location.line < e.line_start ||
        c.location.line > e.line_end
      )
        return {
          ok: false,
          reason: "Line reference outside supplied evidence",
        };
    }
  }
  for (const s of report.investigation_steps) {
    if (s.evidence_ids.some((id) => !byKey.has(id)))
      return { ok: false, reason: "Step cites evidence that was not supplied" };
  }
  // Any file path the AI names must be one we supplied or one quoted in the issue itself.
  const allText = [
    report.summary,
    ...report.claims.map((c) => c.text),
    ...report.investigation_steps.map((s) => s.text),
  ].join("\n");
  for (const m of allText.matchAll(PATH_RE)) {
    if (!knownPaths.has(m[1]) && !issueText.includes(m[1]))
      return {
        ok: false,
        reason: `Report names a file that is not in the evidence (${m[1]})`,
      };
  }
  return { ok: true, report, provider };
}
