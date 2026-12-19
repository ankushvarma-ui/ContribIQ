import { AvailabilityBadge, SkillChips } from './ui.jsx';
import { useApp, timeAgo } from '../state.js';

const FACTOR_LABELS = {
  technical: 'Skill match', clarity: 'Description clarity', contributingDocs: 'Contribution guide', availability: 'Availability',
  reproduction: 'Reproduction info', repoActivity: 'Repo activity', tests: 'Test setup', lowInterest: 'Low competition',
};

export function ScoreBreakdown({ factors, weights }) {
  return (
    <details className="small mt-2">
      <summary className="text-body-secondary">Why this ranking?</summary>
      <ul className="list-unstyled mt-2 mb-0">
        {Object.entries(factors).map(([k, v]) => (
          <li key={k} className="d-flex align-items-center gap-2 mb-1">
            <span className="factor-label">{FACTOR_LABELS[k] ?? k}</span>
            <div className="progress flex-grow-1" role="progressbar" aria-label={FACTOR_LABELS[k]} aria-valuenow={Math.round(v * 100)} aria-valuemin="0" aria-valuemax="100">
              <div className="progress-bar" style={{ width: `${v * 100}%` }} />
            </div>
            <span className="text-body-secondary factor-weight">×{weights?.[k] ?? ''}</span>
          </li>
        ))}
      </ul>
      <p className="text-body-secondary mb-0 mt-1">The score orders opportunities; it is not a probability of success.</p>
    </details>
  );
}

export default function IssueCard({ issue, score, factors, weights, match }) {
  const { skillLabels } = useApp();
  return (
    <article className="card issue-card mb-3">
      <div className="card-body">
        <div className="d-flex flex-wrap justify-content-between gap-2 mb-1">
          <span className="text-body-secondary small">{issue.repository.fullName} #{issue.number}</span>
          <AvailabilityBadge availability={issue.availability} />
        </div>
        <h3 className="h6 mb-2"><a href={`#/issue/${issue.id}`} className="stretched-link-off">{issue.title}</a></h3>
        <div className="small mb-1">
          {issue.labels.length ? issue.labels.slice(0, 5).map((l) => <span key={l} className="badge border text-body-secondary me-1">{l}</span>)
            : <span className="badge border text-body-secondary">unlabelled</span>}
        </div>
        {match && (
          <div className="small">
            <span className="text-body-secondary">Mentioned in issue: </span><SkillChips keys={match.issueMatched} labels={skillLabels} variant="primary" empty="none of your skills" />
            {match.repoMatched.length > 0 && <><span className="text-body-secondary ms-2">Repo uses: </span><SkillChips keys={match.repoMatched} labels={skillLabels} /></>}
            {match.graphMatched?.length > 0 && <div className="text-body-secondary">Related to your skills (a hint, not a match): {match.graphMatched.map((g) => g.path.map((k) => skillLabels[k] ?? k).join(' → ')).join('; ')}</div>}
          </div>
        )}
        <div className="small text-body-secondary mt-1">
          {issue.commentsCount} comments · updated {timeAgo(issue.updatedAt)}{score !== undefined && <> · score {score.toFixed(2)}</>}
        </div>
        {factors && <ScoreBreakdown factors={factors} weights={weights} />}
      </div>
    </article>
  );
}
