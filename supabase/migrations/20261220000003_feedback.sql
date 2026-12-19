-- Due: feedback from Settings, read by the batch's admins under Notifications.
-- Run after 20261220000002_courses.sql.

create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles (id) on delete set null,
  user_name text,
  batch text not null,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  resolved_at timestamptz -- null = still to look at; shared by all the batch's admins
);
create index feedback_batch_idx on public.feedback (batch, created_at desc);

-- Who sent it comes from their session, never from the client.
create function private.feedback_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null then
    raise exception 'not signed in';
  end if;
  if (select count(*) from public.feedback where user_id = me.id and created_at > now() - interval '1 day') >= 10 then
    raise exception 'That''s a lot of feedback for one day. Try again tomorrow.';
  end if;
  new.user_id := me.id;
  new.user_name := coalesce(me.name, split_part(me.email, '@', 1));
  new.batch := me.batch;
  new.body := btrim(new.body, E' \n\r\t');
  return new;
end
$$;
create trigger feedback_before_insert before insert on public.feedback
  for each row execute function private.feedback_before_insert();

alter table public.feedback enable row level security;
create policy "anyone signed in can send feedback" on public.feedback
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "admins read their batch's feedback" on public.feedback
  for select to authenticated using (batch = (select private.admin_batch()));
create policy "admins tick off their batch's feedback" on public.feedback
  for update to authenticated using (batch = (select private.admin_batch())) with check (batch = (select private.admin_batch()));

-- Senders only write the text, admins only tick it off: nobody can change what someone wrote.
revoke all on public.feedback from anon, authenticated;
grant select, insert (body), update (resolved_at) on public.feedback to authenticated;

-- ---------------------------------------------------------------------------
-- Tell the admins. Outbox events can now be about feedback instead of a post.
-- ---------------------------------------------------------------------------
alter table private.outbox alter column post_id drop not null;
alter table private.outbox add column feedback_id uuid references public.feedback (id) on delete cascade;
alter table private.outbox drop constraint outbox_kind_check;
alter table private.outbox add constraint outbox_kind_check check (kind in (
  'submitted', 'approved', 'rejected', 'deadline_set', 'deadline_changed',
  'reminder_24h', 'reminder_2h', 'reminder', 'audience_added', 'feedback'
));
alter table private.outbox add constraint outbox_subject_check check ((kind = 'feedback') = (feedback_id is not null) and (kind = 'feedback') = (post_id is null));

create function private.feedback_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.outbox (kind, feedback_id) values ('feedback', new.id);
  return null;
end
$$;
create trigger feedback_after_insert after insert on public.feedback
  for each row execute function private.feedback_after_insert();
revoke execute on function private.feedback_before_insert(), private.feedback_after_insert() from public;

-- The dispatcher also needs feedback_id.
drop function public.claim_outbox(int);
create function public.claim_outbox(max_rows int default 50)
returns table (id bigint, kind text, post_id uuid, prev_audience text, feedback_id uuid)
language sql security definer set search_path = '' as $$
  update private.outbox o
     set claimed_at = now(), attempts = o.attempts + 1
   where o.id in (
     select x.id from private.outbox x
      where x.sent_at is null and x.attempts < 5
        and (x.claimed_at is null or x.claimed_at < now() - interval '2 minutes')
      order by x.id
      limit max_rows
      for update skip locked
   )
  returning o.id, o.kind, o.post_id, o.prev_audience, o.feedback_id
$$;
revoke execute on function public.claim_outbox(int) from public, anon, authenticated;
grant execute on function public.claim_outbox(int) to service_role;
