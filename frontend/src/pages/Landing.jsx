import { useEffect, useState } from 'react';
import api from '../api.js';
import { useApp, timeAgo } from '../state.js';

export default function Landing() {
  const { skills } = useApp();
  const [repos, setRepos] = useState(null);
  useEffect(() => { api.repositories().then(setRepos).catch(() => setRepos(null)); }, []);

  return (
    <>
      <section className="hero">
        <div className="row align-items-center g-4">
          <div className="col-lg-7">
            <h1 className="display-6">Find GitHub issues you can actually work on.</h1>
            <p className="lead text-body-secondary">
              ContribIQ matches public JavaScript and Node.js issues to the skills you choose, checks public signs that
              someone else is already on them, and collects source-linked evidence to start your investigation.
            </p>
            <div className="d-flex flex-wrap gap-2">
              <a className="btn btn-primary" href={skills.length ? '#/dashboard' : '#/onboarding'}>{skills.length ? 'See recommendations' : 'Choose your skills'}</a>
              <a className="btn btn-outline-secondary" href="#/search">Search issues</a>
            </div>
            <p className="small text-body-secondary mt-3 mb-0">No account needed to browse. Signing in only saves your skills and bookmarks.</p>
          </div>
          <div className="col-lg-5">
            <div className="panel">
              <h2 className="h6">How it works</h2>
              <ol className="small mb-0">
                <li><strong>Skills you pick</strong>, never inferred from your GitHub activity.</li>
                <li><strong>Labelled and unlabelled issues</strong> from a curated set of repositories, not just popular ones.</li>
                <li><strong>Availability indicators</strong> from assignees, comments and linked PRs, shown with their uncertainty.</li>
                <li><strong>Transparent ranking</strong> you can inspect, spread out so everyone does not get the same issues.</li>
                <li><strong>Evidence first</strong>: optional AI explanations must cite collected evidence or are rejected.</li>
              </ol>
            </div>
          </div>
        </div>
      </section>
      <section className="small text-body-secondary">
        {repos ? <>Tracking {repos.items.length} repositories · last synchronised {timeAgo(repos.lastSync)}</> : 'Repository data is currently unavailable.'}
      </section>
    </>
  );
}
