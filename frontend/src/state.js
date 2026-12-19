import { createContext, useContext, useEffect, useState } from 'react';

// Minimal hash router: "#/issue/12?x=1" -> { path: '/issue/12', parts: ['issue','12'], query }.
function parseHash() {
  const raw = window.location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  return { path, parts: path.split('/').filter(Boolean), query: new URLSearchParams(qs || '') };
}

export function useRoute() {
  const [route, setRoute] = useState(parseHash);
  useEffect(() => {
    const on = () => { setRoute(parseHash()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export const navigate = (to) => { window.location.hash = to; };

export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

// Anonymous visitors keep their selected skills locally (not a credential), plus a random
// seed so equally-suitable issues are spread differently between visitors.
const SKILLS_KEY = 'ciq_skills';
export const localSkills = {
  get: () => { try { return JSON.parse(localStorage.getItem(SKILLS_KEY)) ?? []; } catch { return []; } },
  set: (s) => localStorage.setItem(SKILLS_KEY, JSON.stringify(s)),
};
export function viewerSeed() {
  let s = localStorage.getItem('ciq_seed');
  if (!s) {
    // randomUUID only exists on HTTPS or localhost; getRandomValues works everywhere.
    s = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem('ciq_seed', s);
  }
  return s;
}

export function useTheme() {
  const [theme, setTheme] = useState(() => localStorage.getItem('ciq_theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  useEffect(() => {
    document.documentElement.setAttribute('data-bs-theme', theme);
    localStorage.setItem('ciq_theme', theme);
  }, [theme]);
  return [theme, () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))];
}

export const timeAgo = (iso) => {
  if (!iso) return 'never';
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
};
