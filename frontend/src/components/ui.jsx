// Small shared presentational components. All third-party text is rendered as text (never as HTML).
import { timeAgo } from '../state.js';

const AVAIL = {
  potentially_available: { label: 'Potentially available', cls: 'avail-ok', icon: '●' },
  possible_competition: { label: 'Possible competition', cls: 'avail-warn', icon: '◐' },
  likely_occupied: { label: 'Likely occupied', cls: 'avail-bad', icon: '■' },
  unknown: { label: 'Unknown', cls: 'avail-unknown', icon: '?' },
};

export function AvailabilityBadge({ availability, showChecked }) {
  const a = AVAIL[availability?.status] ?? AVAIL.unknown;
  return (
    <span className={`badge avail ${a.cls}`} title="Based on public GitHub activity. Not a guarantee.">
      <span aria-hidden="true">{a.icon}</span> {a.label}
      {showChecked && <span className="fw-normal ms-1">· checked {timeAgo(availability?.checkedAt)}</span>}
    </span>
  );
}

export function SkeletonList({ rows = 4 }) {
  return (
    <div aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="card mb-3"><div className="card-body">
          <div className="skeleton w-50 mb-2" /><div className="skeleton w-75 mb-2" /><div className="skeleton w-25" />
        </div></div>
      ))}
    </div>
  );
}

export function EmptyState({ title, children }) {
  return (
    <div className="empty-state text-center py-5">
      <h2 className="h5">{title}</h2>
      <div className="text-body-secondary">{children}</div>
    </div>
  );
}

export function ErrorAlert({ message, onRetry }) {
  if (!message) return null;
  return (
    <div className="alert alert-danger d-flex justify-content-between align-items-center" role="alert">
      <span>{message}</span>
      {onRetry && <button className="btn btn-sm btn-outline-danger" onClick={onRetry}>Retry</button>}
    </div>
  );
}

export function SkillChips({ keys, labels, variant = 'secondary', empty = '—' }) {
  if (!keys?.length) return <span className="text-body-secondary small">{empty}</span>;
  return keys.map((k) => <span key={k} className={`badge text-bg-${variant} me-1 mb-1`}>{labels?.[k] ?? k}</span>);
}

export function StateBadge({ state }) {
  const map = {
    source_confirmed: ['Source-confirmed fact', 'text-bg-success'],
    unverified_hypothesis: ['Unverified hypothesis', 'text-bg-warning'],
    insufficient_evidence: ['Insufficient evidence', 'text-bg-secondary'],
  };
  const [label, cls] = map[state] ?? ['Unknown', 'text-bg-secondary'];
  return <span className={`badge ${cls}`}>{label}</span>;
}
