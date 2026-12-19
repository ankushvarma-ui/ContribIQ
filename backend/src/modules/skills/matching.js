import taxonomy from "../../config/taxonomy.js";

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const compiled = taxonomy.map((t) => ({
  ...t,
  aliasRe: t.aliases?.length
    ? new RegExp(`(?<![\\w.])(?:${t.aliases.map(esc).join("|")})(?![\\w])`, "i")
    : null,
  // Package names count as an issue mention only in code form: import/require or backticks.
  pkgRe: t.packages?.length
    ? new RegExp(
        `(?:require\\(\\s*['"]|from\\s+['"]|import\\s+['"]|\`)(?:${t.packages.map(esc).join("|")})(?:/[\\w./-]*)?(?:['"]|\`)`,
      )
    : null,
}));

/** Technologies explicitly mentioned in an issue's title, body or labels. */
export function detectMentions({ title = "", body = "", labels = [] }) {
  const text = `${title}\n${(body || "").slice(0, 20000)}\n${labels.join(" ")}`;
  return compiled
    .filter((t) => t.aliasRe?.test(text) || t.pkgRe?.test(text))
    .map((t) => t.key);
}

/** Repository-level technologies confirmed by GitHub language stats and package.json. */
export function repoTechnologies({ languages, manifest }) {
  const out = [];
  if (languages && typeof languages === "object") {
    const total =
      Object.values(languages).reduce((a, b) => a + (Number(b) || 0), 0) || 1;
    for (const t of compiled) {
      for (const lang of t.languages ?? []) {
        const bytes = Number(languages[lang]) || 0;
        if (bytes / total >= 0.02)
          out.push({
            skill_key: t.key,
            source: "language",
            evidence: `${lang} ${Math.round((bytes / total) * 100)}%`,
          });
      }
    }
  }
  if (manifest && typeof manifest === "object") {
    const deps = {
      ...manifest.peerDependencies,
      ...manifest.devDependencies,
      ...manifest.dependencies,
    };
    // A package is its own technology (expressjs/express does not depend on "express").
    if (typeof manifest.name === "string") deps[manifest.name] = "self";
    for (const t of compiled) {
      const pkg = (t.packages ?? []).find((p) => Object.hasOwn(deps, p));
      if (pkg)
        out.push({
          skill_key: t.key,
          source: "manifest",
          evidence: `package.json: ${pkg}`,
        });
    }
    if (
      manifest.engines?.node ||
      manifest.type === "module" ||
      deps["@types/node"]
    ) {
      if (!out.some((o) => o.skill_key === "nodejs"))
        out.push({
          skill_key: "nodejs",
          source: "manifest",
          evidence: "package.json present (Node.js package)",
        });
    }
  }
  // Same key may be confirmed by both sources; keep one row per (key, source).
  return [
    ...new Map(out.map((o) => [`${o.skill_key}:${o.source}`, o])).values(),
  ];
}

/**
 * Compare user skills against one issue.
 * issueMentioned: stated in the issue. repoConfirmed: in the repo's languages/manifest.
 * inferred: repo-level technologies the issue does not mention — possible, not proven, prerequisites.
 * related: Map(skill -> { path, depth, weight }) from the skill graph. A related skill is a weaker hint
 *   than a direct match and never counts as one; it is reported separately in graphMatched.
 */
export function matchSkills(userSkills, { mentioned = [], repoTech = [] }, related = new Map()) {
  const user = userSkills instanceof Set ? userSkills : new Set(userSkills);
  const repoKeys = [...new Set(repoTech)];
  const mentionedSet = new Set(mentioned);
  const issueMatched = mentioned.filter((k) => user.has(k));
  const repoMatched = repoKeys.filter((k) => user.has(k));
  const inferred = repoKeys.filter((k) => !mentionedSet.has(k));
  const hint = (k) => ({ skill: k, ...related.get(k) });
  const graphMatched = mentioned.filter((k) => !user.has(k) && related.has(k)).map(hint);
  const graphRepoMatched = repoKeys.filter((k) => !user.has(k) && related.has(k)).map(hint);
  const maxWeight = (list) => Math.max(0, ...list.map((g) => g.weight));
  let score;
  if (mentioned.length) {
    const graphPart = graphMatched.reduce((a, g) => a + g.weight, 0) * 0.5; // half of the path weight
    score = 0.7 * ((issueMatched.length + graphPart) / mentioned.length)
      + (repoMatched.length ? 0.3 : graphRepoMatched.length ? 0.3 * maxWeight(graphRepoMatched) * 0.5 : 0);
  } else {
    score = repoMatched.length ? 0.6 : 0.6 * maxWeight(graphRepoMatched) * 0.5;
  }
  return {
    eligible: issueMatched.length + repoMatched.length + graphMatched.length + graphRepoMatched.length > 0,
    score: Math.min(1, score),
    issueMentioned: mentioned,
    issueMatched,
    repoConfirmed: repoKeys,
    repoMatched,
    graphMatched,
    graphRepoMatched,
    inferredPrerequisites: inferred,
    missingFromProfile: mentioned.filter((k) => !user.has(k)),
  };
}
