// Keep setup and the profile editor consistent with agency_profiles nullability.
export function companyPatch(values) {
  return {
    business_name: values.business_name.trim(),
    agency_type: values.agency_type || 'Home care agency',
    about: values.about?.trim() || '',
    ein: values.ein?.trim() || null,
    website: values.website?.trim() || null,
    contact_name: values.contact_name?.trim() || null,
  };
}
