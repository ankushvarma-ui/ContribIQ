// Every call to the backend goes through this one Axios instance: same-origin /api, session cookie sent automatically.
import axios from 'axios';

const http = axios.create({ baseURL: '/api', withCredentials: true, timeout: 30000 });

/** Text to show the user for a failed call. */
export function errorMessage(err) {
  if (err?.response?.data?.error?.message) return err.response.data.error.message;
  if (err?.code === 'ECONNABORTED') return 'The request timed out. Please try again.';
  if (!err?.response) return 'Cannot reach the ContribIQ server.';
  return `Request failed (${err.response.status}).`;
}

const data = (p) => p.then((r) => r.data);
const csv = (list) => (list?.length ? list.join(',') : undefined);

const api = {
  me: () => data(http.get('/auth/me')),
  logout: () => data(http.post('/auth/logout')),
  loginUrl: '/api/auth/github/login',
  status: () => data(http.get('/status')),
  skills: () => data(http.get('/skills')),
  profile: () => data(http.get('/users/me')),
  saveProfile: (profile) => data(http.put('/users/me', profile)),
  exportUrl: '/api/users/me/export',
  deleteAccount: () => data(http.delete('/users/me')),
  repositories: () => data(http.get('/repositories')),
  recommendations: ({ skills, seed, includeOccupied }) =>
    data(http.get('/recommendations', { params: { skills: csv(skills), seed, includeOccupied: includeOccupied ? '1' : undefined } })),
  search: (f) => data(http.get('/issues/search', { params: { ...f, skills: csv(f.skills), availability: csv(f.availability) } })),
  issue: (id, skills) => data(http.get(`/issues/${id}`, { params: { skills: csv(skills) } })),
  refreshAvailability: (id) => data(http.post(`/issues/${id}/availability/refresh`)),
  evidence: (id, refresh) => data(http.get(`/issues/${id}/evidence`, { params: { refresh: refresh ? '1' : undefined } })),
  analyze: (issueId) => data(http.post('/analysis', { issueId })),
  latestAnalysis: (issueId) => data(http.get('/analysis', { params: { issueId } })),
  bookmarks: () => data(http.get('/bookmarks')),
  bookmark: (id, note) => data(http.put(`/bookmarks/${id}`, note ? { note } : {})),
  unbookmark: (id) => data(http.delete(`/bookmarks/${id}`)),
  feedback: (issueId, kind, comment) => data(http.post('/feedback', { issueId, kind, comment: comment || undefined })),
};

export default api;
