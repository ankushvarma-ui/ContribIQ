import { useCallback, useEffect, useState } from 'react';
import api, { errorMessage } from '../api.js';
import { useApp, viewerSeed } from '../state.js';
import IssueCard from '../components/IssueCard.jsx';
import { EmptyState, ErrorAlert, SkeletonList, SkillChips } from '../components/ui.jsx';

export default function Dashboard() {
  const { user, skills, skillLabels, profile, loaded } = useApp();
  const [includeOccupied, setIncludeOccupied] = useState(false);
  const [state, setState] = useState({ loading: true, data: null, error: null });

  useEffect(() => { if (profile) setIncludeOccupied(profile.include_occupied); }, [profile]);

  const load = useCallback(async () => {
    if (!skills.length) return setState({ loading: false, data: null, error: null });
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await api.recommendations({ skills: user ? undefined : skills, seed: user ? undefined : viewerSeed(), includeOccupied });
      setState({ loading: false, data, error: null });
    } catch (err) {
      setState({ loading: false, data: null, error: errorMessage(err) });
    }
  }, [skills, user, includeOccupied]);

  useEffect(() => { if (loaded) load(); }, [load, loaded]);

  if (loaded && !skills.length) {
    return <EmptyState title="Choose your skills first"><a className="btn btn-primary mt-2" href={user ? '#/preferences' : '#/onboarding'}>Select skills</a></EmptyState>;
  }
  return (
    <div className="row g-4">
      <aside className="col-lg-3 order-lg-2">
        <div className="panel small">
          <h2 className="h6">Your skills</h2>
          <SkillChips keys={skills} labels={skillLabels} variant="primary" />
          <a className="d-block mt-2" href={user ? '#/preferences' : '#/onboarding'}>Edit skills</a>
          <div className="form-check form-switch mt-3">
            <input className="form-check-input" type="checkbox" role="switch" id="dash-occ" checked={includeOccupied} onChange={(e) => setIncludeOccupied(e.target.checked)} />
            <label className="form-check-label" htmlFor="dash-occ">Include likely occupied</label>
          </div>
          <hr />
          <p className="mb-0 text-body-secondary">
            Ranking is deterministic and uses visible factors. Equally suitable issues are spread across users, and issues
            many people are already viewing rank slightly lower.
          </p>
        </div>
      </aside>
      <section className="col-lg-9 order-lg-1">
        <div className="d-flex justify-content-between align-items-center mb-3">
          <h1 className="h4 mb-0">Recommended for you</h1>
          {state.data && <span className="small text-body-secondary">{state.data.items.length} of {state.data.candidates} candidates</span>}
        </div>
        <ErrorAlert message={state.error} onRetry={load} />
        {state.loading ? <SkeletonList /> : state.data && (
          state.data.items.length === 0
            ? <EmptyState title="No matching issues yet">Try adding related skills, including likely occupied issues, or <a href="#/search">search all issues</a>.</EmptyState>
            : state.data.items.map((r) => <IssueCard key={r.issue.id} {...r} weights={state.data.weights} />)
        )}
      </section>
    </div>
  );
}
