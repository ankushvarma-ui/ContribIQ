import { z } from 'zod';
import { skillKeys } from '../../config/taxonomy.js';

// "a,b,c" -> known skill keys only (unknown keys are a validation error, not silently ignored).
export const skillsParam = z.string().max(1000).optional()
  .transform((s) => (s ? [...new Set(s.split(',').map((x) => x.trim()).filter(Boolean))] : []))
  .pipe(z.array(z.string().refine((k) => skillKeys.has(k), 'Unknown skill')).max(40));

export const idParam = z.object({ id: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER) });

/** Public shape of an issue. Raw GitHub payloads are never sent to the browser. */
export function presentIssue(i) {
  return {
    id: Number(i.id),
    number: i.number,
    title: i.title,
    body: i.body,
    htmlUrl: i.html_url,
    state: i.state,
    labels: i.labels,
    assignees: i.assignees,
    commentsCount: i.comments_count,
    createdAt: i.gh_created_at,
    updatedAt: i.gh_updated_at,
    mentionedSkills: i.mentioned_skills,
    availability: { status: i.availability, reasons: i.availability_reasons, checkedAt: i.availability_checked_at },
    repository: {
      id: Number(i.repository_id),
      fullName: i.repo_full_name,
      htmlUrl: i.repo_html_url,
      skills: i.repo_skills,
      hasContributing: i.repo_has_contributing,
      hasTestScript: i.repo_has_test_script,
      pushedAt: i.repo_pushed_at,
    },
    syncedAt: i.synced_at,
  };
}
