// Small, editable technology taxonomy.
// aliases: matched case-insensitively as whole words in issue text.
// packages: npm package names that confirm the technology in package.json, and that also count as an
//   issue-level mention when written as an import/require or in backticks (avoids "express" the English word).
// languages: GitHub linguist names that confirm the technology at repository level.
const taxonomy = [
  { key: 'javascript', label: 'JavaScript', category: 'language', aliases: ['javascript', 'ecmascript'], languages: ['JavaScript'] },
  { key: 'typescript', label: 'TypeScript', category: 'language', aliases: ['typescript', 'tsconfig'], packages: ['typescript'], languages: ['TypeScript'] },
  { key: 'nodejs', label: 'Node.js', category: 'framework', aliases: ['node.js', 'nodejs'], packages: ['@types/node'] },
  { key: 'html', label: 'HTML', category: 'language', aliases: ['html'], languages: ['HTML'] },
  { key: 'css', label: 'CSS', category: 'language', aliases: ['css', 'stylesheet'], languages: ['CSS', 'SCSS'] },
  { key: 'react', label: 'React', category: 'framework', aliases: ['react.js', 'reactjs', 'jsx', 'react hook', 'useeffect', 'usestate'], packages: ['react', 'react-dom'] },
  { key: 'vue', label: 'Vue', category: 'framework', aliases: ['vue.js', 'vuejs'], packages: ['vue'] },
  { key: 'express', label: 'Express', category: 'framework', aliases: ['express.js', 'expressjs'], packages: ['express'] },
  { key: 'fastify', label: 'Fastify', category: 'framework', aliases: ['fastify'], packages: ['fastify'] },
  { key: 'nextjs', label: 'Next.js', category: 'framework', aliases: ['next.js', 'nextjs'], packages: ['next'] },
  { key: 'vite', label: 'Vite', category: 'tool', aliases: ['vite'], packages: ['vite'] },
  { key: 'webpack', label: 'webpack', category: 'tool', aliases: ['webpack'], packages: ['webpack'] },
  { key: 'babel', label: 'Babel', category: 'tool', aliases: ['babel'], packages: ['@babel/core'] },
  { key: 'eslint', label: 'ESLint', category: 'tool', aliases: ['eslint'], packages: ['eslint'] },
  { key: 'jest', label: 'Jest', category: 'tool', aliases: ['jest'], packages: ['jest'] },
  { key: 'vitest', label: 'Vitest', category: 'tool', aliases: ['vitest'], packages: ['vitest'] },
  { key: 'mocha', label: 'Mocha', category: 'tool', aliases: ['mocha'], packages: ['mocha'] },
  { key: 'postgresql', label: 'PostgreSQL', category: 'database', aliases: ['postgresql', 'postgres'], packages: ['pg', 'postgres'] },
  { key: 'mysql', label: 'MySQL', category: 'database', aliases: ['mysql', 'mariadb'], packages: ['mysql', 'mysql2'] },
  { key: 'mongodb', label: 'MongoDB', category: 'database', aliases: ['mongodb', 'mongoose'], packages: ['mongodb', 'mongoose'] },
  { key: 'redis', label: 'Redis', category: 'database', aliases: ['redis'], packages: ['redis', 'ioredis'] },
  { key: 'sqlite', label: 'SQLite', category: 'database', aliases: ['sqlite'], packages: ['sqlite3', 'better-sqlite3'] },
  { key: 'graphql', label: 'GraphQL', category: 'concept', aliases: ['graphql'], packages: ['graphql'] },
  { key: 'rest-api', label: 'REST APIs', category: 'concept', aliases: ['rest api', 'http api', 'endpoint'] },
  { key: 'websockets', label: 'WebSockets', category: 'concept', aliases: ['websocket', 'websockets'], packages: ['ws', 'socket.io'] },
  { key: 'streams', label: 'Node streams', category: 'concept', aliases: ['readable stream', 'writable stream', 'stream.pipeline', 'backpressure'] },
  { key: 'async', label: 'Async / Promises', category: 'concept', aliases: ['promise', 'async/await', 'event loop'] },
  { key: 'cli', label: 'CLI tools', category: 'concept', aliases: ['command line', 'cli flag', 'argv'], packages: ['commander', 'yargs'] },
  { key: 'testing', label: 'Testing', category: 'concept', aliases: ['unit test', 'test case', 'test coverage', 'flaky test'] },
  { key: 'docs', label: 'Documentation', category: 'concept', aliases: ['documentation', 'readme', 'typo', 'jsdoc'] },
  { key: 'accessibility', label: 'Accessibility', category: 'concept', aliases: ['accessibility', 'a11y', 'aria-', 'screen reader'] },
  { key: 'security', label: 'Security', category: 'concept', aliases: ['security', 'xss', 'csrf', 'sanitize', 'vulnerability'] },
  { key: 'performance', label: 'Performance', category: 'concept', aliases: ['performance', 'memory leak', 'slow', 'benchmark'] },
  { key: 'docker', label: 'Docker', category: 'tool', aliases: ['docker', 'dockerfile', 'docker-compose'] },
  { key: 'github-actions', label: 'GitHub Actions', category: 'tool', aliases: ['github actions', 'workflow file', '.github/workflows'] },
];

// Reviewed, directed skill edges: [from, to, type, weight]. Knowing `from` suggests adjacent familiarity with `to`.
// Used only to widen retrieval with weaker, labelled hints; direct skill evidence always ranks first.
export const SKILL_POLICY_VERSION = 'skills-2026-12-19';
export const relationships = [
  ['typescript', 'javascript', 'builds_on', 0.8],
  ['nodejs', 'javascript', 'builds_on', 0.6],
  ['react', 'javascript', 'builds_on', 0.6],
  ['vue', 'javascript', 'builds_on', 0.6],
  ['nextjs', 'react', 'builds_on', 0.7],
  ['express', 'nodejs', 'requires_runtime', 0.7],
  ['fastify', 'nodejs', 'requires_runtime', 0.7],
  ['jest', 'testing', 'builds_on', 0.5],
  ['vitest', 'testing', 'builds_on', 0.5],
  ['mocha', 'testing', 'builds_on', 0.5],
];

export const contributionTypes = ['bug_fix', 'feature', 'documentation', 'tests', 'refactor', 'performance'];
export const skillKeys = new Set(taxonomy.map((t) => t.key));
export default taxonomy;
