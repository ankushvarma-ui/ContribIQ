import { useState } from 'react';
import api, { errorMessage } from '../api.js';
import { useApp, navigate } from '../state.js';
import { ErrorAlert } from '../components/ui.jsx';

export default function Privacy() {
  const { user, reloadMe } = useApp();
  const [error, setError] = useState(null);
  const [confirming, setConfirming] = useState(false);

  async function logout() {
    try { await api.logout(); await reloadMe(); navigate('/'); } catch (err) { setError(errorMessage(err)); }
  }
  async function deleteAccount() {
    try { await api.deleteAccount(); await reloadMe(); navigate('/'); } catch (err) { setError(errorMessage(err)); }
  }

  return (
    <div className="row justify-content-center"><div className="col-lg-8">
      <h1 className="h4">Privacy and data access</h1>
      <div className="panel mb-3">
        <h2 className="h6">What ContribIQ stores</h2>
        <ul className="small mb-0">
          <li>Signed out: your selected skills and a random ordering seed, only in this browser’s local storage.</li>
          <li>Signed in: your GitHub user id, username and avatar URL; the skills and preferences you choose; bookmarks; feedback; and AI reports you requested.</li>
          <li>Which recommendations you were shown in the last 7 days (used to spread issues across users).</li>
          <li>Not stored: your GitHub access token, email address, private repositories or any GitHub write permission.</li>
          <li>AI explanations receive only public issue text and evidence excerpts, never your identity or credentials.</li>
        </ul>
      </div>
      <ErrorAlert message={error} />
      {user ? (
        <div className="panel">
          <h2 className="h6">Your data</h2>
          <p className="small">Signed in as @{user.login}.</p>
          <div className="d-flex flex-wrap gap-2">
            <a className="btn btn-sm btn-outline-secondary" href={api.exportUrl} download>Download my data (JSON)</a>
            <button className="btn btn-sm btn-outline-secondary" onClick={logout}>Sign out</button>
            {!confirming
              ? <button className="btn btn-sm btn-outline-danger" onClick={() => setConfirming(true)}>Delete account</button>
              : <span className="d-inline-flex gap-2 align-items-center small">
                  This permanently deletes your profile, bookmarks, feedback and reports.
                  <button className="btn btn-sm btn-danger" onClick={deleteAccount}>Delete permanently</button>
                  <button className="btn btn-sm btn-link" onClick={() => setConfirming(false)}>Cancel</button>
                </span>}
          </div>
        </div>
      ) : (
        <p className="small">You are not signed in. <button className="btn btn-link btn-sm p-0 align-baseline" onClick={() => { localStorage.clear(); window.location.reload(); }}>Clear data stored in this browser</button></p>
      )}
    </div></div>
  );
}
