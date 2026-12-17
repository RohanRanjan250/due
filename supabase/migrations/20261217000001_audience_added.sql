-- Due: when a live post is widened to more people (Group A -> Both, or Group A -> Group B),
-- send "New deadline" to just the people who couldn't see it before.
-- Run after 20261130000002_reminders_done_bits.sql.

-- The audience before the change, so the dispatcher can work out who's new.
alter table private.outbox add column prev_audience text;

alter table private.outbox drop constraint outbox_kind_check;
alter table private.outbox add constraint outbox_kind_check check (kind in (
  'submitted', 'approved', 'rejected', 'deadline_set', 'deadline_changed',
  'reminder_24h', 'reminder_2h', 'reminder', 'audience_added'
));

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
  elsif new.status = 'approved' and new.deadline is distinct from old.deadline and new.deadline is not null then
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

-- The dispatcher also needs prev_audience.
drop function public.claim_outbox(int);
create function public.claim_outbox(max_rows int default 50)
returns table (id bigint, kind text, post_id uuid, prev_audience text)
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
  returning o.id, o.kind, o.post_id, o.prev_audience
$$;
revoke execute on function public.claim_outbox(int) from public, anon, authenticated;
grant execute on function public.claim_outbox(int) to service_role;
revoke execute on function private.posts_after_write() from public;
