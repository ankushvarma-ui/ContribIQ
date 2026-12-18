# Risk Register

| ID | Risk | Likelihood | Impact | Mitigation | Status |
|----|------|-----------|--------|------------|--------|
| R1 | GitHub rate limit (60/h unauthenticated) blocks sync | High | High | `GITHUB_TOKEN` (no scopes); ETag; stop on limit; partial job status | Mitigated; needs token for full sync |
| R2 | Availability wrongly shown as free | Medium | Medium | "Potentially" wording; unknown when not observed; re-check before investigating; feedback | Accepted (heuristic) |
| R3 | AI hallucination | High | High | Evidence-id/line/file validation in two services; claim states; optional feature | Mitigated, not eliminated |
| R4 | Prompt injection via issue text | Medium | Medium | Untrusted-data wrapping; strict schema; no tools; output validated | Mitigated, residual |
| R5 | Same issues shown to everyone | Medium | Medium | Per-user tiebreak, per-repo cap, congestion penalty | Mitigated |
| R6 | Keyword matching false positives ("express" as a word) | Medium | Low | Package names only in code form; alias boundaries; tests | Mitigated |
| R7 | DB credentials unavailable in dev environment | High | High | Mocked-DB tests; real integration pending | **Open** |
| R8 | Session theft | Low | High | HttpOnly/Secure/SameSite, hashed ids, expiry | Mitigated |
| R9 | LLM cost / latency | Medium | Medium | Optional; per-user 10/h limit; concurrency 2; timeout | Mitigated |
| R10 | Seed repositories become archived/stale | Medium | Low | Archive check on every sync; activity factor | Mitigated |
