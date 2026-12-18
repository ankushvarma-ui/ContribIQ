import { timeAgo } from '../state.js';

const KIND = {
  issue_description: 'Issue', error_message: 'Error', stack_frame: 'Stack frame', code_block: 'Code sample', identifier: 'Identifier',
  contributing_doc: 'Contribution guide', source_snippet: 'Source', file_reference: 'File', related_pr: 'Pull request', related_issue: 'Related issue',
};

// Only links to github.com are rendered as links; everything else is plain text.
const safeHref = (url) => (typeof url === 'string' && url.startsWith('https://github.com/') ? url : null);

export default function EvidenceList({ evidence }) {
  return (
    <ol className="list-unstyled evidence-list">
      {evidence.map((e) => (
        <li key={e.evidence_key} id={`ev-${e.evidence_key}`} className="card mb-2">
          <div className="card-body py-2">
            <div className="d-flex flex-wrap gap-2 align-items-baseline small">
              <span className="badge text-bg-dark">{e.evidence_key}</span>
              <span className="badge border text-body-secondary">{KIND[e.kind] ?? e.kind}</span>
              {safeHref(e.source_url)
                ? <a href={safeHref(e.source_url)} target="_blank" rel="noopener noreferrer nofollow">{e.title}</a>
                : <span>{e.title}</span>}
              {e.commit_sha && <code className="small">@{e.commit_sha.slice(0, 7)}</code>}
              <span className="text-body-secondary ms-auto">collected {timeAgo(e.collected_at)}</span>
            </div>
            {e.kind !== 'issue_description' && <pre className="evidence-excerpt mt-2 mb-0">{e.excerpt}</pre>}
          </div>
        </li>
      ))}
    </ol>
  );
}
