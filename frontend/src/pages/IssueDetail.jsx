import { useCallback, useEffect, useState } from 'react';
import api, { errorMessage } from '../api.js';
import { useApp, timeAgo } from '../state.js';
import { AvailabilityBadge, ErrorAlert, SkeletonList, SkillChips } from '../components/ui.jsx';
import EvidenceList from '../components/EvidenceList.jsx';

export function Guidance({ guidance }) {
  return (
    <>
      {guidance.insufficientEvidence && <div className="alert alert-secondary small">Insufficient evidence: {guidance.note}</div>}
      <ol className="mb-1">
        {guidance.steps.map((s, i) => (
          <li key={i} className="mb-1">{s.text}{' '}
            {s.evidence.map((k) => <a key={k} href={`#ev-${k}`} onClick={(e) => { e.preventDefault(); document.getElementById(`ev-${k}`)?.scrollIntoView(); }} className="badge text-bg-light border me-1">{k}</a>)}
          </li>
        ))}
      </ol>
      {!guidance.insufficientEvidence && <p className="small text-body-secondary">{guidance.note}</p>}
    </>
  );
}

function FeedbackForm({ issueId }) {
  const [kind, setKind] = useState('irrelevant_recommendation');
  const [comment, setComment] = useState('');
  const [status, setStatus] = useState(null);
  async function submit(e) {
    e.preventDefault();
    try { await api.feedback(issueId, kind, comment.trim()); setStatus('Thanks, your feedback was recorded.'); setComment(''); }
    catch (err) { setStatus(errorMessage(err)); }
  }
  return (
    <form onSubmit={submit} className="small">
      <label className="form-label" htmlFor="fb-kind">Report a problem</label>
      <select id="fb-kind" className="form-select form-select-sm mb-2" value={kind} onChange={(e) => setKind(e.target.value)}>
        <option value="irrelevant_recommendation">Irrelevant recommendation</option>
        <option value="incorrect_availability">Incorrect availability</option>
        <option value="inaccurate_ai_explanation">Inaccurate AI explanation</option>
        <option value="other">Other</option>
      </select>
      <label className="visually-hidden" htmlFor="fb-c">Comment</label>
      <textarea id="fb-c" className="form-control form-control-sm mb-2" rows="2" maxLength={1000} placeholder="Optional details" value={comment} onChange={(e) => setComment(e.target.value)} />
      <button className="btn btn-sm btn-outline-secondary">Send feedback</button>
      {status && <p className="mt-2 mb-0" role="status">{status}</p>}
    </form>
  );
}

export default function IssueDetail({ id }) {
  const { user, skills, skillLabels } = useApp();
  const [state, setState] = useState({ loading: true, error: null, data: null });
  const [ev, setEv] = useState({ loading: true, error: null, data: null });
  const [refreshing, setRefreshing] = useState(false);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    setState({ loading: true, error: null, data: null });
    try { setState({ loading: false, error: null, data: await api.issue(id, user ? undefined : skills) }); }
    catch (err) { setState({ loading: false, error: errorMessage(err), data: null }); }
  }, [id, user, skills]);

  const loadEvidence = useCallback(async (refresh) => {
    setEv((s) => ({ ...s, loading: true, error: null }));
    try { setEv({ loading: false, error: null, data: await api.evidence(id, refresh) }); }
    catch (err) { setEv({ loading: false, error: errorMessage(err), data: null }); }
  }, [id]);

  useEffect(() => { load(); loadEvidence(false); }, [load, loadEvidence]);
  useEffect(() => { if (user) api.bookmarks().then((b) => setSaved(b.items.some((x) => x.issue_id === id))).catch(() => {}); }, [user, id]);

  async function refreshAvailability() {
    setRefreshing(true);
    try {
      const r = await api.refreshAvailability(id);
      setState((s) => ({ ...s, data: { ...s.data, issue: { ...s.data.issue, availability: r.availability }, availabilityRefresh: r.availabilityRefresh } }));
    } catch (err) { setState((s) => ({ ...s, error: errorMessage(err) })); }
    finally { setRefreshing(false); }
  }

  async function toggleBookmark() {
    try { saved ? await api.unbookmark(id) : await api.bookmark(id); setSaved(!saved); }
    catch (err) { setState((s) => ({ ...s, error: errorMessage(err) })); }
  }

  if (state.loading) return <SkeletonList rows={2} />;
  if (!state.data) return <ErrorAlert message={state.error} onRetry={load} />;
  const { issue, match, availabilityRefresh } = state.data;

  return (
    <div className="row g-4">
      <div className="col-12">
        <p className="small text-body-secondary mb-1">
          <a href={issue.repository.htmlUrl} target="_blank" rel="noopener noreferrer">{issue.repository.fullName}</a> · #{issue.number} · opened {timeAgo(issue.createdAt)} · updated {timeAgo(issue.updatedAt)}
        </p>
        <h1 className="h4">{issue.title}</h1>
        <div className="d-flex flex-wrap gap-2 align-items-center">
          <a className="btn btn-sm btn-dark" href={issue.htmlUrl} target="_blank" rel="noopener noreferrer">Open on GitHub</a>
          <a className="btn btn-sm btn-primary" href={`#/issue/${id}/report`}>Investigation report</a>
          {user && <button className="btn btn-sm btn-outline-secondary" onClick={toggleBookmark} aria-pressed={saved}>{saved ? 'Saved ✓' : 'Save issue'}</button>}
        </div>
        <ErrorAlert message={state.error} />
      </div>

      <div className="col-lg-8">
        <h2 className="h6">Issue description</h2>
        <pre className="issue-body">{issue.body || '(no description provided)'}</pre>
        <h2 className="h5 mt-4">Investigation guidance</h2>
        <p className="small text-body-secondary">Built from the evidence below without AI. It shows where to look, not a confirmed cause.</p>
        <ErrorAlert message={ev.error} onRetry={() => loadEvidence(false)} />
        {ev.loading ? <SkeletonList rows={2} /> : ev.data && (
          <>
            <Guidance guidance={ev.data.guidance} />
            {ev.data.warnings?.map((w) => <div key={w} className="alert alert-warning small py-2">{w}</div>)}
            <div className="d-flex justify-content-between align-items-center mt-3">
              <h2 className="h6 mb-0">Evidence ({ev.data.evidence.length})</h2>
              {user && <button className="btn btn-sm btn-link" onClick={() => loadEvidence(true)}>Re-collect</button>}
            </div>
            <EvidenceList evidence={ev.data.evidence} />
          </>
        )}
      </div>

      <aside className="col-lg-4">
        <div className="panel mb-3">
          <h2 className="h6">Availability</h2>
          <AvailabilityBadge availability={issue.availability} showChecked />
          {availabilityRefresh?.stale && <div className="alert alert-warning small py-2 mt-2 mb-0">Could not re-check ({availabilityRefresh.error}). Showing the last known status.</div>}
          <ul className="small mt-2 ps-3">
            {issue.availability.reasons.map((r, i) => <li key={i}>{r.text}</li>)}
          </ul>
          <p className="small text-body-secondary">Based on public assignees, comments and linked pull requests. It cannot guarantee nobody is working on this; ask on the issue before starting.</p>
          {user
            ? <button className="btn btn-sm btn-outline-primary" onClick={refreshAvailability} disabled={refreshing}>{refreshing ? 'Checking…' : 'Re-check now'}</button>
            : <p className="small mb-0"><a href="#/signin">Sign in</a> to re-check live GitHub activity before you start.</p>}
        </div>
        <div className="panel mb-3 small">
          <h2 className="h6">Technical match</h2>
          <dl className="mb-0">
            <dt>Mentioned in the issue</dt><dd><SkillChips keys={issue.mentionedSkills} labels={skillLabels} variant="primary" empty="No technology explicitly mentioned" /></dd>
            <dt>Confirmed in the repository</dt><dd><SkillChips keys={issue.repository.skills} labels={skillLabels} empty="Unknown" /></dd>
            {match && <>
              <dt>Possible prerequisites (repository-level, not confirmed for this issue)</dt><dd><SkillChips keys={match.inferredPrerequisites} labels={skillLabels} variant="light" /></dd>
              {(match.graphMatched?.length > 0 || match.graphRepoMatched?.length > 0) && <><dt>Related to your skills through the skill graph (a hint, not proof)</dt>
                <dd>{[...match.graphMatched, ...match.graphRepoMatched].map((g) => `${g.path.map((k) => skillLabels[k] ?? k).join(' → ')} (weight ${g.weight})`).join('; ')}</dd></>}
              <dt>Mentioned but not in your skills</dt><dd><SkillChips keys={match.missingFromProfile} labels={skillLabels} variant="warning" empty="None" /></dd>
            </>}
          </dl>
        </div>
        <div className="panel small">
          <h2 className="h6">Repository</h2>
          <ul className="list-unstyled mb-0">
            <li>Contribution guide: {issue.repository.hasContributing == null ? 'unknown' : issue.repository.hasContributing ? 'yes' : 'not found'}</li>
            <li>Test script: {issue.repository.hasTestScript == null ? 'unknown' : issue.repository.hasTestScript ? 'yes' : 'not found'}</li>
            <li>Last push: {timeAgo(issue.repository.pushedAt)}</li>
            <li>Data synchronised: {timeAgo(issue.syncedAt)}</li>
          </ul>
        </div>
        {user && <div className="panel mt-3"><FeedbackForm issueId={id} /></div>}
      </aside>
    </div>
  );
}
