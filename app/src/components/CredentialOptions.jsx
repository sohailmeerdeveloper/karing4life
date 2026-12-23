import { useRef, useState } from 'react';
import './credential-picker.css';

const GROUPS = {
  'Non-Skilled Care': [
    'Newborn/Child caregiver', 'Live-in caregiver', 'Companion caregiver', 'Personal caregiver',
    'Respite caregiver', 'Hospice/Palliative caregiver', 'Occasional caregiver',
    'HHA (Home Health Aide)', 'PCA (Personal Care Assistant)', 'CNA (Certified Nursing Assistant)',
  ],
  'Skilled Care': [
    'LPN (Licensed Practical Nurse)', 'RN (Registered Nurse)', 'Physical Therapist',
    'Speech Therapist', 'Occupational Therapist', 'Educational Therapist', 'Doula',
  ],
};

export function SignupCredential({ initialValue = '' }) {
  const dialog = useRef(null);
  const select = useRef(null);
  const [value, setValue] = useState(initialValue);
  function choose(label) {
    select.current.value = label;
    select.current.dispatchEvent(new Event('change', { bubbles: true }));
    dialog.current.close();
  }
  return <>
    <select className="select credential-native" id="gCred" required ref={select} defaultValue={initialValue}
      onChange={event => setValue(event.target.value)}>
      <CredentialOptions />
    </select>
    <button type="button" className="select credential-trigger" id="credential-trigger"
      aria-haspopup="dialog" aria-labelledby="credential-label credential-trigger"
      onClick={() => dialog.current.showModal()}>
      {value || 'Choose a credential'}
    </button>
    <dialog className="credential-picker" ref={dialog} aria-label="Choose a credential">
      <button type="button" className="btn btn-ghost" onClick={() => dialog.current.close()}>Cancel</button>
      {Object.entries(GROUPS).map(([group, labels]) => (
        <section key={group}>
          <h3>{group}</h3>
          {labels.map(label => <button key={label} type="button" aria-pressed={value === label}
            onClick={() => choose(label)}>{label}</button>)}
        </section>
      ))}
    </dialog>
  </>;
}

export default function CredentialOptions({ current }) {
  // Keep older saved labels selectable until the member chooses a replacement.
  return <>
    <option value="">Choose a credential</option>
    {current && !Object.values(GROUPS).flat().includes(current) && <option>{current}</option>}
    {Object.entries(GROUPS).map(([group, labels]) => (
      <optgroup key={group} label={group}>{labels.map((label) => <option key={label}>{label}</option>)}</optgroup>
    ))}
  </>;
}
