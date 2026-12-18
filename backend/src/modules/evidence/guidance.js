// Conventional (non-AI) investigation guidance built only from collected evidence.
export function buildGuidance(evidence, issue) {
  const by = (kind) => evidence.filter((e) => e.kind === kind);
  const keys = (list) => list.map((e) => e.evidence_key);
  const steps = [];
  const docs = by('contributing_doc');
  if (docs.length) steps.push({ text: 'Read the contribution guidelines before starting (setup, tests, PR conventions).', evidence: keys(docs) });
  else steps.push({ text: 'No contribution guide was found; check the README for setup and test commands.', evidence: [] });
  steps.push({ text: 'Comment on the issue to confirm it is still wanted and nobody else is working on it.', evidence: [] });
  if (by('error_message').length || by('stack_frame').length) {
    steps.push({ text: 'Reproduce the reported error locally and confirm the same message / stack trace.', evidence: keys([...by('error_message'), ...by('stack_frame')]) });
  } else if (by('code_block').length) {
    steps.push({ text: 'Run the code sample from the issue to reproduce the behaviour.', evidence: keys(by('code_block')) });
  } else {
    steps.push({ text: 'The issue has no reproduction steps; ask the author for a minimal example if needed.', evidence: [] });
  }
  const src = by('source_snippet');
  if (src.length) steps.push({ text: `Start reading at ${src.map((s) => `${s.path}:${s.line_start}-${s.line_end}`).join(', ')}.`, evidence: keys(src) });
  const ids = by('identifier');
  if (ids.length) steps.push({ text: `Search the repository for: ${ids.map((e) => e.title.replace(/^Identifier /, '')).join(', ')}.`, evidence: keys(ids) });
  const prs = by('related_pr');
  if (prs.length) steps.push({ text: 'Review linked pull requests to avoid duplicating earlier attempts.', evidence: keys(prs) });
  const hist = by('related_issue');
  if (hist.length) steps.push({ text: 'Check related issues for previous discussion or fixes.', evidence: keys(hist) });
  steps.push({ text: 'Add or update a test that fails before your change and passes after it.', evidence: [] });
  const insufficient = !src.length && !by('file_reference').length;
  return {
    steps,
    insufficientEvidence: insufficient,
    note: insufficient
      ? 'No source files could be identified from the issue. Guidance is limited to issue-level evidence; no root cause is suggested.'
      : 'Source references come from the issue text; they show where to look, not a confirmed cause.',
    issueUrl: issue.html_url,
  };
}
