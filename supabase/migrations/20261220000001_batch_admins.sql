-- Due: admins only manage their own batch, and two notification/approval fixes.
-- Run after 20261217000001_audience_added.sql.

-- ---------------------------------------------------------------------------
-- An admin is an admin of their own batch. Before this, any admin could read,
-- approve and edit every batch's posts and read every profile.
-- ---------------------------------------------------------------------------

-- The batch the signed-in user runs; null if they aren't an admin.
create function private.admin_batch() returns text
language sql stable security definer set search_path = '' as $$
  select batch from public.profiles where id = auth.uid() and role = 'admin'
$$;
revoke execute on function private.admin_batch() from public;
grant execute on function private.admin_batch() to authenticated;

-- "(select ...)" makes Postgres work these out once per query instead of once per row.
drop policy "read own profile, admins read all" on public.profiles;
create policy "read own profile, admins read their batch" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or batch = (select private.admin_batch()));

drop policy "approved posts of my batch, my own posts, or admin" on public.posts;
create policy "approved posts of my batch, my own posts, or admin of the batch" on public.posts
  for select to authenticated
  using (
    (status = 'approved' and batch = (select private.my_batch()))
    or author_id = (select auth.uid())
    or batch = (select private.admin_batch())
  );

drop policy "admins edit any post" on public.posts;
create policy "admins edit their batch's posts" on public.posts
  for update to authenticated
  using (batch = (select private.admin_batch()))
  with check (batch = (select private.admin_batch()));

drop policy "admins delete any post, authors delete unapproved ones" on public.posts;
create policy "admins delete their batch's posts, authors delete unapproved ones" on public.posts
  for delete to authenticated
  using (
    batch = (select private.admin_batch())
    or (author_id = (select auth.uid()) and status <> 'approved')
  );

-- ---------------------------------------------------------------------------
-- updated_at now also moves when only the audience changes, so the app can tell
-- that a post was edited between an admin reading it and approving it.
-- ---------------------------------------------------------------------------
create or replace function private.posts_before_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Authors (non-admins) may only edit the content of their own pending post.
  if auth.uid() is not null and old.batch is distinct from private.admin_batch() then
    new.status := old.status;
    new.reject_reason := old.reject_reason;
    new.approved_at := old.approved_at;
    new.approved_by := old.approved_by;
    new.reminded_24h_at := old.reminded_24h_at;
    new.reminded_2h_at := old.reminded_2h_at;
  end if;
  new.id := old.id;
  new.batch := old.batch;
  new.author_id := old.author_id;
  new.author_name := old.author_name;
  new.created_at := old.created_at;
  new.title := btrim(new.title);

  if new.status = 'approved' and old.status <> 'approved' then
    new.approved_at := now();
    new.approved_by := coalesce(auth.uid(), new.approved_by);
    new.reject_reason := null;
  end if;

  -- A new deadline gets fresh reminders.
  if new.deadline is distinct from old.deadline then
    new.reminded_24h_at := null;
    new.reminded_2h_at := null;
  end if;

  if row(new.title, new.url, new.note, new.deadline, new.audience, new.status, new.reject_reason)
     is distinct from row(old.title, old.url, old.note, old.deadline, old.audience, old.status, old.reject_reason) then
    new.updated_at := now();
  end if;
  return private.premark_reminders(new);
end
$$;

-- ---------------------------------------------------------------------------
-- Correcting a closed post to another past date no longer notifies everyone.
-- ---------------------------------------------------------------------------
create or replace function private.posts_after_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into private.outbox (kind, post_id)
    values (case when new.status = 'approved' then 'approved' else 'submitted' end, new.id);
    return null;
  end if;

  if new.status = 'approved' and old.status <> 'approved' then
    insert into private.outbox (kind, post_id) values ('approved', new.id);
  elsif new.status = 'rejected' and old.status <> 'rejected' then
    insert into private.outbox (kind, post_id) values ('rejected', new.id);
  elsif new.status = 'approved' and new.deadline is distinct from old.deadline and new.deadline > now() then
    insert into private.outbox (kind, post_id)
    values (case when old.deadline is null then 'deadline_set' else 'deadline_changed' end, new.id);
  end if;

  -- Already live and it was for one group: whoever wasn't in that group is new to it.
  -- ('all' and 'bits' both already reach the whole batch, so widening from those adds nobody.)
  if new.status = 'approved' and old.status = 'approved'
     and new.audience is distinct from old.audience
     and old.audience not in ('all', 'bits') then
    insert into private.outbox (kind, post_id, prev_audience) values ('audience_added', new.id, old.audience);
  end if;
  return null;
end
$$;
