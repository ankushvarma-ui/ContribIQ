import { useEffect, useState } from 'react';
import api, { errorMessage } from '../api.js';
import { useApp, navigate } from '../state.js';
import SkillPicker from '../components/SkillPicker.jsx';
import { ErrorAlert, SkeletonList } from '../components/ui.jsx';

const TYPE_LABELS = { bug_fix: 'Bug fixes', feature: 'Features', documentation: 'Documentation', tests: 'Tests', refactor: 'Refactoring', performance: 'Performance' };

/** Skill onboarding (first visit) and developer preferences (edit) share this form. */
export default function ProfileForm({ mode }) {
  const { user, profile, setProfile, catalog, skills, setAnonSkills } = useApp();
  const [selected, setSelected] = useState(skills);
  const [experience, setExperience] = useState(profile?.experience ?? 'beginner');
  const [types, setTypes] = useState(profile?.contribution_types ?? []);
  const [includeOccupied, setIncludeOccupied] = useState(profile?.include_occupied ?? false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setSelected(profile.skills); setExperience(profile.experience); setTypes(profile.contribution_types); setIncludeOccupied(profile.include_occupied);
  }, [profile]);

  const toggleType = (t) => setTypes(types.includes(t) ? types.filter((x) => x !== t) : [...types, t]);

  async function submit(e) {
    e.preventDefault();
    setError(null); setSaved(false);
    if (!selected.length) { setError('Select at least one skill.'); return; }
    if (!user) { setAnonSkills(selected); navigate('/dashboard'); return; }
    setSaving(true);
    try {
      const r = await api.saveProfile({ skills: selected, experience, contribution_types: types, include_occupied: includeOccupied });
      setProfile(r.profile);
      if (mode === 'onboarding') navigate('/dashboard'); else setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (!catalog.skills.length) return <SkeletonList rows={3} />;
  return (
    <form onSubmit={submit} className="row g-4">
      <div className="col-12">
        <h1 className="h3">{mode === 'onboarding' ? 'What can you work with?' : 'Developer preferences'}</h1>
        <p className="text-body-secondary mb-0">
          Pick the technologies you are comfortable with. ContribIQ never infers your skills from GitHub activity.
          {!user && ' Without an account, your selection is stored only in this browser.'}
        </p>
      </div>
      <div className="col-lg-8"><SkillPicker skills={catalog.skills} selected={selected} onChange={setSelected} /></div>
      <div className="col-lg-4">
        <div className="panel">
          {user ? (
            <>
              <label className="form-label h6" htmlFor="exp">Self-reported experience</label>
              <select id="exp" className="form-select mb-3" value={experience} onChange={(e) => setExperience(e.target.value)}>
                <option value="beginner">Beginner</option><option value="intermediate">Intermediate</option><option value="advanced">Advanced</option>
              </select>
              <fieldset className="mb-3">
                <legend className="h6">Preferred contribution types</legend>
                {catalog.contributionTypes.map((t) => (
                  <div className="form-check" key={t}>
                    <input className="form-check-input" type="checkbox" id={`ct-${t}`} checked={types.includes(t)} onChange={() => toggleType(t)} />
                    <label className="form-check-label" htmlFor={`ct-${t}`}>{TYPE_LABELS[t] ?? t}</label>
                  </div>
                ))}
              </fieldset>
              <div className="form-check form-switch mb-3">
                <input className="form-check-input" type="checkbox" role="switch" id="occ" checked={includeOccupied} onChange={(e) => setIncludeOccupied(e.target.checked)} />
                <label className="form-check-label" htmlFor="occ">Also show likely occupied issues</label>
              </div>
            </>
          ) : <p className="small text-body-secondary">Sign in to also save experience level and contribution preferences.</p>}
          <p className="small">{selected.length} skill{selected.length === 1 ? '' : 's'} selected</p>
          <ErrorAlert message={error} />
          {saved && <div className="alert alert-success py-2" role="status">Preferences saved.</div>}
          <button className="btn btn-primary w-100" disabled={saving}>{saving ? 'Saving…' : mode === 'onboarding' ? 'Show my recommendations' : 'Save preferences'}</button>
        </div>
      </div>
    </form>
  );
}
