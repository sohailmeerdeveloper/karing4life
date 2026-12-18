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
