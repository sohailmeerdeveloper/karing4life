begin;
set local lock_timeout = '5s';

-- Retire the unchecked signature so old clients cannot bypass snapshot validation.
drop function public.admin_verify(uuid, text, text, text);

create function public.admin_verify(uid uuid, p_kind text, p_decision text,
                                    p_expected_ids uuid[], p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  pending_ids uuid[];
  member_roles text[];
  changed integer;
begin
  if auth.uid() is null or public.is_admin() is not true then
    raise exception 'Admins only.' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('verified','rejected') or
     p_kind is null or p_kind not in ('family','caregiver','agency','socialworker') then
    raise exception 'Invalid review.';
  end if;

  -- Serialize reviewers. The document FK takes a key-share lock on this
  -- parent during inserts. Lock the children too, against pending removals.
  select roles into member_roles from public.profiles where id = uid for update;
  if not found or (p_kind = any(member_roles)) is not true then
    raise exception 'Documents changed.' using errcode = 'PT409';
  end if;
  select array_agg(d.id order by d.id) into pending_ids from (
    select id from public.verification_documents
    where user_id = uid and status = 'pending' order by id for update
  ) d;
  if pending_ids is null or pending_ids is distinct from
      array(select x from unnest(p_expected_ids) x order by x) then
    raise exception 'Documents changed.' using errcode = 'PT409';
  end if;

  update public.verification_documents
     set status = case when p_decision = 'verified' then 'approved' else 'rejected' end,
         note = coalesce(p_note, note), reviewed_by = auth.uid(), reviewed_at = now()
   where user_id = uid and id = any(pending_ids) and status = 'pending';
  get diagnostics changed = row_count;
  if changed <> cardinality(pending_ids) then
    raise exception 'Documents changed.' using errcode = 'PT409';
  end if;

  case p_kind
    when 'caregiver' then update public.caregiver_profiles set verification = p_decision where user_id = uid;
    when 'agency' then update public.agency_profiles set verification = p_decision where user_id = uid;
    when 'socialworker' then update public.social_worker_profiles set verification = p_decision where user_id = uid;
    when 'family' then update public.family_profiles set verification = p_decision where user_id = uid;
  end case;
  if not found then raise exception 'Profile changed.' using errcode = 'PT409'; end if;

  perform public.push_notification(uid, 'verification',
    case when p_decision = 'verified' then 'You''re verified' else 'Verification needs another look' end,
    case when p_decision = 'verified' then 'Your verified badge is now showing on your profile.'
         else coalesce(p_note, 'Please upload a clearer document.') end,
    '/portal/' || p_kind || '/verification');
  perform public.log_admin('verify_' || p_decision, p_kind, uid::text,
    jsonb_build_object('note', p_note, 'document_ids', pending_ids));
end $$;
revoke all on function public.admin_verify(uuid,text,text,uuid[],text) from public, anon;
grant execute on function public.admin_verify(uuid,text,text,uuid[],text) to authenticated;
notify pgrst, 'reload schema';
commit;
