import api from '../api.js';
import { useApp } from '../state.js';

const ERRORS = {
  invalid_state: 'Sign-in could not be verified (the request may have expired or been tampered with). Please try again.',
  exchange_failed: 'GitHub sign-in failed. Please try again.',
  disabled: 'GitHub sign-in is not configured on this server.',
};

export default function SignIn({ error }) {
  const { user, authEnabled, loaded } = useApp();
  if (user) return <div className="alert alert-info">You are signed in as @{user.login}. <a href="#/dashboard">Go to recommendations</a></div>;
  return (
    <div className="row justify-content-center">
      <div className="col-md-7 col-lg-5">
        <h1 className="h3 mb-3">Sign in</h1>
        {error && <div className="alert alert-danger" role="alert">{ERRORS[error] ?? 'Sign-in failed.'}</div>}
        <div className="card"><div className="card-body">
          <p>Signing in lets you save skills, bookmarks and investigation reports.</p>
          <ul className="small text-body-secondary">
            <li>ContribIQ requests <strong>no GitHub scopes</strong>: only your public username and avatar.</li>
            <li>No access to private repositories and no write access. Your GitHub token is discarded after sign-in.</li>
            <li>Your session is kept in a secure, HttpOnly cookie.</li>
          </ul>
          {loaded && !authEnabled
            ? <div className="alert alert-secondary mb-0">Sign-in is not configured on this server. You can still browse and search issues.</div>
            : <a className="btn btn-dark w-100" href={api.loginUrl}>Continue with GitHub</a>}
        </div></div>
        <p className="small mt-3"><a href="#/search">Continue without an account</a></p>
      </div>
    </div>
  );
}
