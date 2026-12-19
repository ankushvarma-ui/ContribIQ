// Public-evidence availability heuristic. It can never prove an issue is free; statuses are indicators.
const DAY = 86400000;
const CLAIM_RE = /\b(?:i(?:'d| would) (?:like|love|want) to (?:work|take|fix|tackle|pick)|can i (?:work|take|pick|try|grab)|may i (?:work|take)|could i (?:work|take)|i(?:'ll| will) (?:work|take|pick|fix|tackle|submit)|(?:i'?m|i am) (?:working|on it|currently working)|working on (?:this|it|a fix|a pr)|assign (?:it |this )?(?:to )?me|please assign|let me (?:work|take|fix|try))\b/i;

export const isClaimComment = (text) => CLAIM_RE.test(text || '');

/**
 * @param issue  { state, assignees: string[], html_url }
 * @param events GitHub timeline events, or null when they were not fetched (=> unknown).
 */
export function computeAvailability(issue, events, now = new Date()) {
  const reasons = [];
  const ageDays = (iso) => (iso ? (now - new Date(iso)) / DAY : Infinity);

  if (issue.state !== 'open') {
    return { status: 'likely_occupied', reasons: [{ code: 'closed', text: 'Issue is closed' }] };
  }
  if (issue.assignees?.length) {
    reasons.push({ code: 'assigned', text: `Assigned to ${issue.assignees.join(', ')}` });
  }

  if (!Array.isArray(events)) {
    if (reasons.length) return { status: 'likely_occupied', reasons };
    return { status: 'unknown', reasons: [{ code: 'not_checked', text: 'Comments and linked pull requests have not been checked yet' }] };
  }

  // Only pull requests in this repository count; forks and other projects often just mention the issue.
  const repoPrefix = issue.html_url?.match(/^https:\/\/github\.com\/[^/]+\/[^/]+\//i)?.[0].toLowerCase();
  let openPr = false;
  let competition = false;
  for (const ev of events) {
    if (ev.event === 'cross-referenced' && ev.source?.issue?.pull_request) {
      const src = ev.source.issue;
      if (repoPrefix && !String(src.html_url).toLowerCase().startsWith(repoPrefix)) continue;
      if (src.state === 'open') {
        openPr = true;
        reasons.push({ code: 'open_pr', text: `Open pull request #${src.number} references this issue`, url: src.html_url });
      } else if (src.pull_request.merged_at) {
        competition = true;
        reasons.push({ code: 'merged_pr', text: `Merged pull request #${src.number} references this issue (may be partially fixed)`, url: src.html_url });
      } else if (ageDays(src.updated_at) <= 90) {
        competition = true;
        reasons.push({ code: 'closed_pr_recent', text: `Recently closed pull request #${src.number} attempted this`, url: src.html_url });
      }
    } else if (ev.event === 'connected') {
      openPr = true;
      reasons.push({ code: 'connected_pr', text: 'A pull request was linked to this issue' });
    } else if (ev.event === 'commented' && isClaimComment(ev.body)) {
      const days = ageDays(ev.created_at);
      const who = ev.user?.login || ev.actor?.login || 'someone';
      if (days <= 90) {
        competition = true;
        reasons.push({ code: 'claim_comment', text: `${who} said they would work on it ${Math.floor(days)} day(s) ago`, at: ev.created_at });
      } else {
        reasons.push({ code: 'stale_claim', text: `${who} offered to work on it ${Math.floor(days)} days ago (stale)`, at: ev.created_at });
      }
    }
  }

  if (openPr || issue.assignees?.length) return { status: 'likely_occupied', reasons };
  if (competition) return { status: 'possible_competition', reasons };
  reasons.push({ code: 'no_signals', text: 'No assignee, claim comment or linked pull request found in public activity' });
  return { status: 'potentially_available', reasons };
}
