import { useCallback, useEffect, useMemo, useState } from 'react';
import api from './api.js';
import { AppContext, useRoute, useTheme, localSkills, navigate } from './state.js';
import Landing from './pages/Landing.jsx';
import SignIn from './pages/SignIn.jsx';
import ProfileForm from './pages/ProfileForm.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Search from './pages/Search.jsx';
import IssueDetail from './pages/IssueDetail.jsx';
import Report from './pages/Report.jsx';
import Saved from './pages/Saved.jsx';
import Privacy from './pages/Privacy.jsx';
import { EmptyState } from './components/ui.jsx';

function Nav({ user, authEnabled, theme, toggleTheme, path }) {
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const link = (to, label) => (
    <li className="nav-item"><a className={`nav-link ${path === to.slice(1) ? 'active' : ''}`} aria-current={path === to.slice(1) ? 'page' : undefined} href={`#${to.slice(1)}`}>{label}</a></li>
  );
  return (
    <nav className="navbar navbar-expand-lg border-bottom bg-body sticky-top">
      <div className="container">
        <a className="navbar-brand fw-semibold" href="#/">Contrib<span className="text-primary">IQ</span></a>
        <button className="navbar-toggler" type="button" aria-controls="main-nav" aria-expanded={open} aria-label="Toggle navigation" onClick={() => setOpen(!open)}>
          <span className="navbar-toggler-icon" />
        </button>
        <div id="main-nav" className={`collapse navbar-collapse ${open ? 'show' : ''}`}>
          <ul className="navbar-nav me-auto">
            {link('#/dashboard', 'Discover')}
            {link('#/search', 'Search')}
            {user && link('#/saved', 'Saved')}
            {link(user ? '#/preferences' : '#/onboarding', 'Skills')}
          </ul>
          <ul className="navbar-nav align-items-lg-center gap-lg-2">
            <li className="nav-item">
              <button className="btn btn-sm btn-outline-secondary" onClick={toggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}>
                {theme === 'dark' ? 'Light' : 'Dark'} theme
              </button>
            </li>
            {user ? (
              <li className="nav-item"><a className="nav-link" href="#/privacy">@{user.login}</a></li>
            ) : authEnabled && (
              <li className="nav-item"><a className="btn btn-sm btn-primary" href="#/signin">Sign in</a></li>
            )}
          </ul>
        </div>
      </div>
    </nav>
  );
}

export default function App() {
  const route = useRoute();
  const [theme, toggleTheme] = useTheme();
  const [me, setMe] = useState({ user: null, authEnabled: false, loaded: false });
  const [profile, setProfile] = useState(null);
  const [catalog, setCatalog] = useState({ skills: [], contributionTypes: [] });
  const [anonSkills, setAnonSkills] = useState(localSkills.get);

  const reloadMe = useCallback(async () => {
    try {
      const m = await api.me();
      // Load the profile before marking "loaded", so pages never see a signed-in user with no skills yet.
      const p = m.user ? (await api.profile()).profile : null;
      setProfile(p);
      setMe({ ...m, loaded: true });
    } catch {
      setMe({ user: null, authEnabled: false, loaded: true });
    }
  }, []);

  useEffect(() => { reloadMe(); api.skills().then(setCatalog).catch(() => {}); }, [reloadMe]);

  const ctx = useMemo(() => ({
    user: me.user,
    authEnabled: me.authEnabled,
    loaded: me.loaded,
    profile,
    setProfile,
    reloadMe,
    catalog,
    skillLabels: Object.fromEntries(catalog.skills.map((s) => [s.key, s.label])),
    skills: me.user ? profile?.skills ?? [] : anonSkills,
    setAnonSkills: (s) => { localSkills.set(s); setAnonSkills(s); },
  }), [me, profile, catalog, anonSkills, reloadMe]);

  const [a, b, c] = route.parts;
  let page;
  if (!a) page = <Landing />;
  else if (a === 'signin') page = <SignIn error={route.query.get('error')} />;
  else if (a === 'onboarding') page = <ProfileForm mode="onboarding" />;
  else if (a === 'preferences') page = <ProfileForm mode="preferences" />;
  else if (a === 'dashboard') page = <Dashboard />;
  else if (a === 'search') page = <Search />;
  else if (a === 'issue' && /^\d+$/.test(b ?? '') && c === 'report') page = <Report id={Number(b)} />;
  else if (a === 'issue' && /^\d+$/.test(b ?? '')) page = <IssueDetail key={b} id={Number(b)} />;
  else if (a === 'saved') page = <Saved />;
  else if (a === 'privacy') page = <Privacy />;
  else page = <EmptyState title="Page not found"><a href="#/" onClick={() => navigate('/')}>Back to start</a></EmptyState>;

  return (
    <AppContext.Provider value={ctx}>
      <a className="visually-hidden-focusable" href="#main">Skip to content</a>
      <Nav user={me.user} authEnabled={me.authEnabled} theme={theme} toggleTheme={toggleTheme} path={route.path} />
      <main id="main" className="container py-4">{page}</main>
      <footer className="container py-4 small text-body-secondary border-top">
        ContribIQ uses public GitHub data. Availability and rankings are indicators, not guarantees.
      </footer>
    </AppContext.Provider>
  );
}
