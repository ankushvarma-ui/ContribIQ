import { useEffect, useState } from 'react';
import api, { errorMessage } from '../api.js';
import { useApp, timeAgo } from '../state.js';
import { ErrorAlert, SkeletonList, StateBadge } from '../components/ui.jsx';
import EvidenceList from '../components/EvidenceList.jsx';
import { Guidance } from './IssueDetail.jsx';

const Refs = ({ ids }) => ids.map((k) => <a key={k} href={`#ev-${k}`} onClick={(e) => { e.preventDefault(); document.getElementById(`ev-${k}`)?.scrollIntoView(); }} className="badge text-bg-light border ms-1">{k}</a>);

function AiReport({ analysis }) {
  if (analysis.status !== 'completed') {
    return (
      <div className="alert alert-secondary">
        <strong>AI analysis unavailable.</strong> {analysis.rejection_reason ? `Reason: ${analysis.rejection_reason}.` : ''} The evidence and guidance below do not depend on AI.
      </div>
    );
  }
  const r = analysis.report;
  return (
    <div className="card mb-4"><div className="card-body">
      <div className="d-flex justify-content-between small text-body-secondary mb-2">
        <span>AI explanation ({analysis.provider})</span><span>{timeAgo(analysis.created_at)}</span>
      </div>
      <div className="alert alert-warning small py-2">
        AI-generated. Evidence references were checked to exist, which does not make the statements correct. Hypotheses are not verified bugs, and nothing here was tested.
      </div>
      <p>{r.summary}</p>
      {(r.reported_behaviour || r.expected_behaviour) && (
        <div className="row small mb-3">
          <div className="col-md-6"><strong>Reported:</strong> {r.reported_behaviour ?? 'not stated'}</div>
          <div className="col-md-6"><strong>Expected:</strong> {r.expected_behaviour ?? 'not stated'}</div>
        </div>
      )}
      {r.claims.length > 0 && <>
        <h3 className="h6">Findings</h3>
        <ul className="list-unstyled">
          {r.claims.map((c, i) => <li key={i} className="mb-2"><StateBadge state={c.state} /> {c.text}<Refs ids={c.evidence_ids} />{c.location && <span className="small text-body-secondary"> (line {c.location.line})</span>}</li>)}
        </ul>
      </>}
      {r.investigation_steps.length > 0 && <>
        <h3 className="h6">Suggested investigation steps</h3>
        <ol>{r.investigation_steps.map((s, i) => <li key={i}>{s.text}<Refs ids={s.evidence_ids} /></li>)}</ol>
      </>}
      {r.learning_requirements.length > 0 && <><h3 className="h6">You may need to learn</h3><ul>{r.learning_requirements.map((x) => <li key={x}>{x}</li>)}</ul></>}
      {r.clarification_questions.length > 0 && <><h3 className="h6">Questions to ask maintainers</h3><ul className="mb-0">{r.clarification_questions.map((x) => <li key={x}>{x}</li>)}</ul></>}
    </div></div>
  );
}

export default function Report({ id }) {
  const { user } = useApp();
  const [issue, setIssue] = useState(null);
  const [ev, setEv] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    api.issue(id).then((d) => setIssue(d.issue)).catch((e) => setError(errorMessage(e)));
    api.evidence(id).then(setEv).catch((e) => setError(errorMessage(e)));
    if (user) api.latestAnalysis(id).then((d) => setAnalysis(d.analysis)).catch(() => {});
  }, [id, user]);

  async function run() {
    setRunning(true); setError(null);
    try { const d = await api.analyze(id); setAnalysis(d.analysis); setEv({ evidence: d.evidence, guidance: d.guidance, warnings: d.warnings }); }
    catch (err) { setError(errorMessage(err)); }
    finally { setRunning(false); }
  }

  return (
    <div className="row justify-content-center"><div className="col-lg-9">
      <p className="small mb-1"><a href={`#/issue/${id}`}>← Back to issue</a></p>
      <h1 className="h4">Technical investigation report</h1>
      {issue && <p className="text-body-secondary">{issue.repository.fullName} #{issue.number}: {issue.title}</p>}
      <ErrorAlert message={error} />

      <section className="mb-4">
        <h2 className="h5">AI explanation <span className="badge text-bg-light border fw-normal">optional</span></h2>
        {!user ? <p className="small text-body-secondary"><a href="#/signin">Sign in</a> to request an AI explanation. Everything else on this page works without it.</p>
          : <>
            {analysis && <AiReport analysis={analysis} />}
            <button className="btn btn-outline-primary btn-sm" onClick={run} disabled={running}>{running ? 'Analysing… (this can take a minute)' : analysis ? 'Run again' : 'Generate AI explanation'}</button>
          </>}
      </section>

      <section>
        <h2 className="h5">Evidence-based guidance</h2>
        {!ev ? <SkeletonList rows={2} /> : <>
          <Guidance guidance={ev.guidance} />
          <h3 className="h6 mt-3">Evidence</h3>
          <EvidenceList evidence={ev.evidence} />
        </>}
      </section>
    </div></div>
  );
}
