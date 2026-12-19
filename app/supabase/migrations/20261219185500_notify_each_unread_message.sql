-- Record every new message separately so each unread message can be emailed.
create or replace function public.on_message() returns trigger
language plpgsql security definer set search_path = public as
$$
declare c conversations; other uuid; n int; sender_name text; sender_role text; k text; plain text;
begin
  plain := btrim(coalesce(new.body, ''));
  if char_length(plain) = 0 then raise exception 'Write a message first.' using errcode = 'P0001'; end if;
  if char_length(plain) > 4000 then raise exception 'Messages can be up to 4,000 characters.' using errcode = 'P0001'; end if;
  select * into c from conversations where id = new.conversation_id;
  if c.id is null then raise exception 'Conversation not found.' using errcode = 'P0001'; end if;
  select count(*) into n from messages where sender_id = new.sender_id and created_at > now() - interval '1 minute';
  if n >= setting_int('messages_per_minute') then
    raise exception 'You''re sending messages very quickly. Please wait a moment.' using errcode = 'P0001';
  end if;
  k := private.msg_key();
  if k is null then raise exception 'Messaging is unavailable right now. Please try again shortly.' using errcode = 'P0001'; end if;

  new.body_enc := private.msg_enc(plain, k);
  new.body := '';

  update conversations set last_message_at = new.created_at, last_message = '',
    last_message_enc = private.msg_enc(left(plain, 140), k),
    a_read_at = case when new.sender_id = user_a then new.created_at else a_read_at end,
    b_read_at = case when new.sender_id = user_b then new.created_at else b_read_at end
   where id = c.id;

  other := case when new.sender_id = c.user_a then c.user_b else c.user_a end;
  sender_role := case when new.sender_id = c.user_a then c.role_a else c.role_b end;
  select case when sender_role = 'agency' then coalesce(nullif(a.business_name,''), p.full_name)
              when sender_role in ('family') then short_name(p.full_name)
              else p.full_name end
    into sender_name
    from profiles p left join agency_profiles a on a.user_id = p.id where p.id = new.sender_id;
  -- Each message gets its own notification and delivery claim.
  perform push_notification(other, 'message', 'New message from ' || coalesce(nullif(sender_name,''),'a member'),
    'Open the conversation to read it.',
    '/portal/' || (case when other = c.user_a then c.role_a else c.role_b end) || '/messages/' || c.id::text);
  return new;
end $$;
