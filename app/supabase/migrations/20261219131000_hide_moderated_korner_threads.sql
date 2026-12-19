-- Match the public feed's visibility rules when loading a discussion.
create or replace function public.kk_thread(pid uuid)
returns table (id uuid, body text, created_at timestamptz, mine boolean, author_name text)
language sql stable security definer set search_path = public
as $$
  select c.id, c.body, c.created_at, c.author_id = auth.uid(), public.short_name(commenter.full_name)
  from public.kk_comments c
  join public.profiles commenter on commenter.id = c.author_id
  join public.kk_posts post on post.id = c.post_id
  join public.profiles owner on owner.id = post.author_id
  where post.id = pid and post.status <> 'hidden' and owner.status = 'active'
  order by c.created_at
$$;
