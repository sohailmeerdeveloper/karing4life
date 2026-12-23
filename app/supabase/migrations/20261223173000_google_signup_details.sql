-- The former role-only endpoint must not remain callable by older clients.
begin;
drop function if exists public.complete_google_signup(text);
drop function if exists k4l_private.complete_google_signup(text);

create or replace function public.complete_google_signup(
  account_type text, details jsonb, accepted_terms boolean
) returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  member public.profiles%rowtype;
  cred text := details->>'credential';
begin
  if uid is null or not exists (
    select from auth.users where id=uid and raw_app_meta_data->>'provider'='google'
      and email_confirmed_at is not null and nullif(email,'') is not null
  ) then
    raise exception 'Sign in with Google to continue.' using errcode='42501';
  end if;
  if accepted_terms is not true then raise exception 'Please accept the terms.'; end if;
  if jsonb_typeof(details->'full_name') is distinct from 'string'
     or details->>'full_name' !~ '[^[:space:]]' then
    raise exception 'Enter your full name.';
  end if;
  if account_type='family' then
    if not exists (select from public.regions where active and key=details->>'region_key')
       or coalesce(details->>'recipient','') not in ('Adult','Pediatric')
       or coalesce(details->>'duration','') not in ('Long-term','Short-term','Fill-in') then
      raise exception 'Select a region, care recipient and duration.';
    end if;
  elsif account_type='agency' then
    if jsonb_typeof(details->'business_name') is distinct from 'string'
       or details->>'business_name' !~ '[^[:space:]]' then
      raise exception 'Enter the business name.';
    end if;
  elsif account_type='socialworker' then
    if cred is null or cred not in ('MSW','LCSW') then raise exception 'Choose a credential.'; end if;
  elsif account_type='caregiver' then
    if cred is null or cred not in (
      'Newborn/Child caregiver','Live-in caregiver','Companion caregiver','Personal caregiver',
      'Respite caregiver','Hospice/Palliative caregiver','Occasional caregiver',
      'HHA (Home Health Aide)','PCA (Personal Care Assistant)','CNA (Certified Nursing Assistant)',
      'LPN (Licensed Practical Nurse)','RN (Registered Nurse)','Physical Therapist',
      'Speech Therapist','Occupational Therapist','Educational Therapist','Doula'
    ) then raise exception 'Choose your primary credential.'; end if;
  else
    raise exception 'Choose a valid account type.';
  end if;

  select * into member from public.profiles where id=uid for update;
  if not found then
    perform k4l_private.create_member(uid,account_type,details);
    return;
  end if;

  -- Repair an incomplete legacy signup without changing role, trial or verification.
  if member.status <> 'active' or member.roles is distinct from array[account_type] then
    raise exception 'This account cannot be set up again.' using errcode='42501';
  end if;
  if account_type='family' then
    update public.family_profiles set recipient=details->>'recipient', duration=details->>'duration',
      care_types=array(select key from public.care_categories where active
        and jsonb_typeof(details->'care_types')='array' and (details->'care_types') ? key order by sort)
      where user_id=uid and (recipient is null or duration is null or member.region_key is null);
  elsif account_type='agency' then
    update public.agency_profiles set business_name=left(details->>'business_name',140)
      where user_id=uid and nullif(trim(business_name),'') is null;
  elsif account_type='caregiver' then
    update public.caregiver_profiles set credential=cred,
      service_regions=array(select key from public.regions where active
        and jsonb_typeof(details->'service_regions')='array' and (details->'service_regions') ? key order by sort)
      where user_id=uid and nullif(trim(credential),'') is null;
  else
    update public.social_worker_profiles set credential=cred, organization=nullif(left(trim(details->>'organization'),140),'')
      where user_id=uid and nullif(trim(credential),'') is null;
  end if;
  if not found and nullif(trim(member.full_name),'') is not null then
    raise exception 'This account cannot be set up again.' using errcode='42501';
  end if;
  update public.profiles set full_name=left(details->>'full_name',120),
    region_key=case when account_type='family' then details->>'region_key' else region_key end
    where id=uid;
end $$;

revoke all on function public.complete_google_signup(text,jsonb,boolean) from public, anon;
grant execute on function public.complete_google_signup(text,jsonb,boolean) to authenticated;
notify pgrst, 'reload schema';
commit;
