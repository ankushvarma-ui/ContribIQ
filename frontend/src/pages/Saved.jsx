import { useCallback, useEffect, useState } from 'react';
import api, { errorMessage } from '../api.js';
import { useApp, timeAgo } from '../state.js';
import { AvailabilityBadge, EmptyState, ErrorAlert, SkeletonList } from '../components/ui.jsx';

export default function Saved() {
  const { user, loaded } = useApp();
  const [state, setState] = useState({ loading: true, items: [], error: null });

  const load = useCallback(async () => {
    try { setState({ loading: false, items: (await api.bookmarks()).items, error: null }); }
    catch (err) { setState({ loading: false, items: [], error: errorMessage(err) }); }
  }, []);
  useEffect(() => { if (user) load(); }, [user, load]);

  async function remove(id) {
    try { await api.unbookmark(id); setState((s) => ({ ...s, items: s.items.filter((b) => b.issue_id !== id) })); }
    catch (err) { setState((s) => ({ ...s, error: errorMessage(err) })); }
  }

  if (loaded && !user) return <EmptyState title="Sign in to save issues"><a className="btn btn-primary mt-2" href="#/signin">Sign in</a></EmptyState>;
  return (
    <>
      <h1 className="h4 mb-3">Saved issues</h1>
      <ErrorAlert message={state.error} onRetry={load} />
      {state.loading ? <SkeletonList rows={3} /> : state.items.length === 0
        ? <EmptyState title="Nothing saved yet">Use “Save issue” on an issue page to keep it here.</EmptyState>
        : (
          <ul className="list-group">
            {state.items.map((b) => (
              <li key={b.issue_id} className="list-group-item d-flex flex-wrap gap-2 align-items-center">
                <div className="flex-grow-1">
                  <div className="small text-body-secondary">{b.repo_full_name} #{b.number} · saved {timeAgo(b.created_at)}{b.state === 'closed' && ' · closed'}</div>
                  <a href={`#/issue/${b.issue_id}`}>{b.title}</a>
                </div>
                <AvailabilityBadge availability={{ status: b.availability, checkedAt: b.availability_checked_at }} />
                <button className="btn btn-sm btn-outline-danger" onClick={() => remove(b.issue_id)} aria-label={`Remove ${b.title}`}>Remove</button>
              </li>
            ))}
          </ul>
        )}
    </>
  );
}
