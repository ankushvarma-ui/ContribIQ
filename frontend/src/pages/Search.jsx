import { useCallback, useEffect, useState } from 'react';
import api, { errorMessage } from '../api.js';
import { useApp } from '../state.js';
import IssueCard from '../components/IssueCard.jsx';
import { EmptyState, ErrorAlert, SkeletonList } from '../components/ui.jsx';

const AVAIL = [['potentially_available', 'Potentially available'], ['possible_competition', 'Possible competition'], ['unknown', 'Unknown'], ['likely_occupied', 'Likely occupied']];
const initial = { q: '', mySkills: true, availability: [], labelled: 'any', repository: '', page: 1 };

export default function Search() {
  const { skills } = useApp();
  const [form, setForm] = useState(initial);
  const [query, setQuery] = useState(initial);
  const [repos, setRepos] = useState([]);
  const [showFilters, setShowFilters] = useState(false);
  const [state, setState] = useState({ loading: true, data: null, error: null });

  useEffect(() => { api.repositories().then((r) => setRepos(r.items)).catch(() => {}); }, []);

  const run = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await api.search({
        q: query.q || undefined, skills: query.mySkills ? skills : [], availability: query.availability,
        labelled: query.labelled, repository: query.repository || undefined, page: query.page,
      });
      setState({ loading: false, data, error: null });
    } catch (err) {
      setState({ loading: false, data: null, error: errorMessage(err) });
    }
  }, [query, skills]);

  useEffect(() => { run(); }, [run]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const toggleAvail = (v) => set('availability', form.availability.includes(v) ? form.availability.filter((x) => x !== v) : [...form.availability, v]);
  const submit = (e) => { e.preventDefault(); setQuery({ ...form, page: 1 }); setShowFilters(false); };
  const pages = state.data ? Math.ceil(state.data.total / state.data.pageSize) : 0;

  return (
    <div className="row g-4">
      <div className="col-12">
        <h1 className="h4">Advanced issue search</h1>
        <form className="d-flex gap-2" role="search" onSubmit={submit}>
          <label className="visually-hidden" htmlFor="q">Search text</label>
          <input id="q" className="form-control" type="search" maxLength={200} placeholder="e.g. memory leak stream, TypeError router" value={form.q} onChange={(e) => set('q', e.target.value)} />
          <button className="btn btn-primary">Search</button>
          <button type="button" className="btn btn-outline-secondary d-lg-none" aria-expanded={showFilters} aria-controls="filters" onClick={() => setShowFilters(!showFilters)}>Filters</button>
        </form>
      </div>
      <aside id="filters" className={`col-lg-3 ${showFilters ? '' : 'd-none d-lg-block'}`}>
        <form className="panel small" onSubmit={submit}>
          <div className="form-check form-switch mb-3">
            <input className="form-check-input" type="checkbox" role="switch" id="mine" checked={form.mySkills} disabled={!skills.length} onChange={(e) => set('mySkills', e.target.checked)} />
            <label className="form-check-label" htmlFor="mine">Match my skills{!skills.length && ' (none selected)'}</label>
          </div>
          <fieldset className="mb-3">
            <legend className="h6">Availability</legend>
            {AVAIL.map(([v, l]) => (
              <div className="form-check" key={v}>
                <input className="form-check-input" type="checkbox" id={`av-${v}`} checked={form.availability.includes(v)} onChange={() => toggleAvail(v)} />
                <label className="form-check-label" htmlFor={`av-${v}`}>{l}</label>
              </div>
            ))}
          </fieldset>
          <label className="form-label h6" htmlFor="lab">Labels</label>
          <select id="lab" className="form-select form-select-sm mb-3" value={form.labelled} onChange={(e) => set('labelled', e.target.value)}>
            <option value="any">Labelled and unlabelled</option><option value="labelled">Labelled only</option><option value="unlabelled">Unlabelled only</option>
          </select>
          <label className="form-label h6" htmlFor="repo">Repository</label>
          <select id="repo" className="form-select form-select-sm mb-3" value={form.repository} onChange={(e) => set('repository', e.target.value)}>
            <option value="">All repositories</option>
            {repos.map((r) => <option key={r.id} value={r.full_name}>{r.full_name}</option>)}
          </select>
          <div className="d-flex gap-2">
            <button className="btn btn-sm btn-primary">Apply</button>
            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => { setForm(initial); setQuery(initial); }}>Reset</button>
          </div>
        </form>
      </aside>
      <section className="col-lg-9">
        <ErrorAlert message={state.error} onRetry={run} />
        {state.loading ? <SkeletonList /> : state.data && (
          state.data.items.length === 0 ? <EmptyState title="No issues found">Try fewer filters or different words.</EmptyState> : (
            <>
              <p className="small text-body-secondary">{state.data.total} open issues</p>
              {state.data.items.map((i) => <IssueCard key={i.id} issue={i} />)}
              {pages > 1 && (
                <nav aria-label="Search result pages" className="d-flex justify-content-between align-items-center">
                  <button className="btn btn-sm btn-outline-secondary" disabled={query.page <= 1} onClick={() => setQuery({ ...query, page: query.page - 1 })}>Previous</button>
                  <span className="small">Page {query.page} of {pages}</span>
                  <button className="btn btn-sm btn-outline-secondary" disabled={query.page >= pages} onClick={() => setQuery({ ...query, page: query.page + 1 })}>Next</button>
                </nav>
              )}
            </>
          )
        )}
      </section>
    </div>
  );
}
