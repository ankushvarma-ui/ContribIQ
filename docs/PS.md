# Problem Statement

Contribution-discovery tools mostly recommend issues by language, repository popularity and labels such as
`good first issue`. As a result:

- many developers are pointed at the same few issues, while suitable **unlabelled** issues in smaller
  repositories are overlooked;
- it is hard to tell whether an issue is **already being worked on**;
- technical requirements and the relevant code are hard to locate in an unfamiliar repository;
- AI-only tools add hallucination, cost, privacy and reliability problems.

**ContribIQ** is a secure, evidence-based contribution-discovery platform. It:

1. discovers public GitHub issues (labelled and unlabelled) from a bounded set of JS/Node repositories;
2. matches them deterministically to skills the developer selects (never inferred from GitHub activity);
3. shows public availability indicators (`potentially available`, `possible competition`, `likely occupied`,
   `unknown`) without claiming certainty;
4. ranks with transparent, configurable weights and spreads recommendations across users;
5. collects source-linked technical evidence and non-AI investigation guidance;
6. optionally adds an AI explanation that must cite the collected evidence, or is rejected.

Core discovery works with the AI service switched off.
