import { z } from 'zod';

// Only the fields ContribIQ relies on are required; everything else is kept raw. Unknown -> nullable.
const login = z.object({ login: z.string() }).loose();

export const repoSchema = z.object({
  id: z.number().int(),
  full_name: z.string(),
  html_url: z.string().url(),
  description: z.string().nullable().optional(),
  private: z.boolean(),
  archived: z.boolean(),
  disabled: z.boolean().optional(),
  default_branch: z.string().nullable().optional(),
  language: z.string().nullable().optional(),
  stargazers_count: z.number().int().nullable().optional(),
  pushed_at: z.string().nullable().optional(),
  license: z.object({ spdx_id: z.string().nullable().optional() }).loose().nullable().optional(),
}).loose();

export const issueSchema = z.object({
  id: z.number().int(),
  number: z.number().int(),
  title: z.string(),
  body: z.string().nullable().optional(),
  html_url: z.string().url(),
  state: z.enum(['open', 'closed']),
  labels: z.array(z.union([z.string(), z.object({ name: z.string().nullable().optional() }).loose()])).default([]),
  assignees: z.array(login).nullable().optional(),
  user: login.nullable().optional(),
  comments: z.number().int().default(0),
  created_at: z.string(),
  updated_at: z.string(),
  pull_request: z.unknown().optional(),
}).loose();

export const timelineEventSchema = z.object({
  event: z.string().nullable().optional(),
  created_at: z.string().nullable().optional(),
  actor: login.nullable().optional(),
  user: login.nullable().optional(),
  author_association: z.string().nullable().optional(),
  body: z.string().nullable().optional(),
  assignee: login.nullable().optional(),
  source: z.object({
    issue: z.object({
      number: z.number().int().optional(),
      html_url: z.string().optional(),
      state: z.string().optional(),
      pull_request: z.object({ merged_at: z.string().nullable().optional() }).loose().nullable().optional(),
      updated_at: z.string().optional(),
      user: login.nullable().optional(),
    }).loose().optional(),
  }).loose().nullable().optional(),
}).loose();

export const contentFileSchema = z.object({
  type: z.literal('file'),
  path: z.string(),
  size: z.number().int(),
  encoding: z.string().optional(),
  content: z.string().optional(),
  html_url: z.string().nullable().optional(),
  sha: z.string(),
}).loose();

/** Split a list into valid parsed records and a count of rejected ones (never throws). */
export function parseEach(schema, list) {
  const valid = [];
  let rejected = 0;
  for (const item of list ?? []) {
    const r = schema.safeParse(item);
    if (r.success) valid.push(r.data); else rejected++;
  }
  return { valid, rejected };
}
