const CATEGORY_LABELS = { language: 'Languages', framework: 'Frameworks & runtimes', database: 'Databases', tool: 'Tools', concept: 'Concepts' };

export default function SkillPicker({ skills, selected, onChange }) {
  const toggle = (key) => onChange(selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key]);
  const groups = Object.keys(CATEGORY_LABELS).map((cat) => [cat, skills.filter((s) => s.category === cat)]);
  return groups.map(([cat, list]) => list.length > 0 && (
    <fieldset key={cat} className="mb-3">
      <legend className="h6">{CATEGORY_LABELS[cat]}</legend>
      <div className="d-flex flex-wrap gap-2">
        {list.map((s) => {
          const id = `skill-${s.key}`;
          return (
            <span key={s.key}>
              <input type="checkbox" className="btn-check" id={id} checked={selected.includes(s.key)} onChange={() => toggle(s.key)} />
              <label className="btn btn-sm btn-outline-primary" htmlFor={id}>{s.label}</label>
            </span>
          );
        })}
      </div>
    </fieldset>
  ));
}
