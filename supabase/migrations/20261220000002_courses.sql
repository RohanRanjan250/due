-- Due: terms and courses.
-- Run after 20261220000001_batch_admins.sql, before deploying the app version that uses it.
--
--   terms             16 per batch (4 a year for 4 years), with editable dates
--   courses           the catalogue: one row per course name, shared by every batch
--   course_offerings  a course taught to one batch in one term
--   enrollments       what a person chose (no row = the default: core yes, elective no)
--   posts.offering_id the course a post is for (null = general: forms, events, older posts)
--
-- Everything is keyed by batch. Opening Due to another batch is still one insert into
-- private.allowed_batches; its terms are created by a trigger.

-- ---------------------------------------------------------------------------
-- Terms
-- ---------------------------------------------------------------------------
create table public.terms (
  id bigint generated always as identity primary key,
  batch text not null references private.allowed_batches (batch) on update cascade,
  number int not null check (number between 1 and 16),
  starts_on date not null,
  ends_on date not null,
  unique (batch, number),
  check (ends_on > starts_on)
);

-- Term 1 starts in July of the year the batch joined, then a new one every 3 months: in Oct-Dec 2026
-- 24bcs is in Term 10 and 25bcs in Term 6. Admins correct the dates as each term comes up.
create function private.seed_terms(b text) returns void
language sql security definer set search_path = '' as $$
  insert into public.terms (batch, number, starts_on, ends_on)
  select b, n, (joined + (n - 1) * interval '3 months')::date, (joined + n * interval '3 months' - interval '1 day')::date
  from (select make_date(2000 + left(b, 2)::int, 7, 1) as joined) j, generate_series(1, 16) n
  on conflict do nothing
$$;
select private.seed_terms(batch) from private.allowed_batches;

create function private.batch_added() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.seed_terms(new.batch);
  return null;
end
$$;
create trigger batch_added after insert on private.allowed_batches
  for each row execute function private.batch_added();

-- ---------------------------------------------------------------------------
-- Courses, and who takes them
-- ---------------------------------------------------------------------------
create table public.courses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 60),
  -- "Data  Structures" and "data-structures" are one course; C, C++ and C# are three.
  name_key text not null generated always as (regexp_replace(lower(name), '[^a-z0-9+#]+', '', 'g')) stored unique
    check (name_key <> ''),
  created_at timestamptz not null default now()
);

create table public.course_offerings (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses (id),
  term_id bigint not null references public.terms (id),
  batch text not null, -- always the term's batch; kept here so access rules don't need a join
  kind text not null default 'core' check (kind in ('core', 'elective')),
  created_at timestamptz not null default now(),
  unique (term_id, course_id)
);
create index course_offerings_batch_idx on public.course_offerings (batch);

create table public.enrollments (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  offering_id uuid not null references public.course_offerings (id) on delete cascade,
  taking boolean not null,
  primary key (user_id, offering_id)
);
create index enrollments_offering_idx on public.enrollments (offering_id);

alter table public.posts add column offering_id uuid references public.course_offerings (id) on delete set null;
create index posts_offering_idx on public.posts (offering_id);

-- The course before a live post was moved, next to prev_audience.
alter table private.outbox add column prev_offering_id uuid;

alter table public.terms enable row level security;
alter table public.courses enable row level security;
alter table public.course_offerings enable row level security;
alter table public.enrollments enable row level security;

-- Read-only from the app: changes go through the functions below.
create policy "my batch's terms" on public.terms
  for select to authenticated using (batch = (select private.my_batch()));
create policy "course names" on public.courses
  for select to authenticated using (true);
create policy "my batch's courses" on public.course_offerings
  for select to authenticated using (batch = (select private.my_batch()));

create policy "manage own course choices" on public.enrollments
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.course_offerings o where o.id = offering_id and o.batch = (select private.my_batch()))
  );
grant select on public.terms, public.courses, public.course_offerings to authenticated;
grant select, insert, update, delete on public.enrollments to authenticated;

-- ---------------------------------------------------------------------------
-- Who a post is for. The ONE place this is decided: the feed, Past, the calendar
-- and notifications all use it, so they can't disagree.
-- (No "set search_path" on purpose: that would stop Postgres inlining it. All names are qualified.)
-- ---------------------------------------------------------------------------
create function private.can_see(p_user uuid, p_group text, p_audience text, p_offering uuid) returns boolean
language sql stable as $$
  select (p_group is null or p_audience in ('all', 'bits') or p_audience = p_group)
     and (p_offering is null or coalesce(
       (select e.taking from public.enrollments e where e.user_id = p_user and e.offering_id = p_offering),
       (select o.kind = 'core' from public.course_offerings o where o.id = p_offering),
       false
     ))
$$;

-- One person's posts. Scopes: 'upcoming' (and date TBA), 'past' (newest first), 'calendar' (from 2 days ago).
-- p_everything: the whole batch's posts, not just their courses and group.
create function public.feed_posts(p_user uuid, p_scope text, p_everything boolean default false, p_limit int default 500)
returns setof public.posts
language sql stable security definer set search_path = '' as $$
  select p.*
    from public.profiles me
    join public.posts p on p.batch = me.batch and p.status = 'approved'
   where me.id = p_user
     and case p_scope
           when 'upcoming' then p.deadline is null or p.deadline >= now()
           when 'past' then p.deadline < now()
           when 'calendar' then p.deadline >= now() - interval '2 days'
         end
     and (p_everything or private.can_see(me.id, me.group_name, p.audience, p.offering_id))
   order by case when p_scope = 'past' then p.deadline end desc, p.deadline nulls last, p.created_at
   limit p_limit
$$;

create function public.my_posts(p_scope text, p_everything boolean default false, p_limit int default 500)
returns setof public.posts
language sql stable security definer set search_path = '' as $$
  select * from public.feed_posts(auth.uid(), p_scope, p_everything, p_limit)
$$;

-- Everyone a queued notification goes to (one array, so Supabase's 1000-row limit can't cut it short).
create function public.post_recipients(p_event bigint) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(u.id), '{}')
    from private.outbox ev
    join public.posts p on p.id = ev.post_id
    join public.profiles u on u.batch = p.batch
   where ev.id = p_event
     and private.can_see(u.id, u.group_name, p.audience, p.offering_id)
     -- Moved to more people: skip whoever could already see it.
     and (ev.kind <> 'audience_added' or not private.can_see(u.id, u.group_name, ev.prev_audience, ev.prev_offering_id))
     -- Reminders skip people who've marked it done.
     and (ev.kind not like 'reminder%' or not exists (
       select 1 from public.post_done d where d.post_id = p.id and d.user_id = u.id))
$$;

-- ---------------------------------------------------------------------------
-- Posts and their course
-- ---------------------------------------------------------------------------
create function private.posts_check_course() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.offering_id is not null and not exists (
    select 1 from public.course_offerings o where o.id = new.offering_id and o.batch = new.batch
  ) then
    raise exception 'That course isn''t in your batch any more. Pick another one.';
  end if;
  return new;
end
$$;
create trigger posts_check_course before insert or update on public.posts
  for each row execute function private.posts_check_course();

-- Changing the course counts as an edit, so a post can't be approved unread (see approvePost in the app).
create function private.posts_touch_course() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.offering_id is distinct from old.offering_id then
    new.updated_at := now();
  end if;
  return new;
end
$$;
create trigger posts_touch_course before update on public.posts
  for each row execute function private.posts_touch_course();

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

  -- Already live, and now for other people: notify whoever is new to it (see post_recipients).
  -- Nobody is new if the whole batch already had it, or if two courses are just being merged.
  if new.status = 'approved' and old.status = 'approved'
     and (new.audience is distinct from old.audience or new.offering_id is distinct from old.offering_id)
     and not (old.audience in ('all', 'bits') and old.offering_id is null)
     and coalesce(current_setting('due.merging', true), '') <> 'on' then
    insert into private.outbox (kind, post_id, prev_audience, prev_offering_id)
    values ('audience_added', new.id, old.audience, old.offering_id);
  end if;
  return null;
end
$$;

-- ---------------------------------------------------------------------------
-- What the app calls
-- ---------------------------------------------------------------------------

-- My batch's terms and courses, and which ones I take.
create function public.my_courses() returns json
language sql stable security definer set search_path = '' as $$
  with me as (select id, batch from public.profiles where id = auth.uid()),
       today as (select (now() at time zone 'Asia/Kolkata')::date as d)
  select json_build_object(
    'terms', (
      select coalesce(json_agg(json_build_object(
        'id', t.id, 'number', t.number, 'starts_on', t.starts_on, 'ends_on', t.ends_on,
        'state', case when t.ends_on < today.d then 'past' when t.starts_on > today.d then 'upcoming' else 'ongoing' end
      ) order by t.number), '[]')
      from public.terms t, me, today where t.batch = me.batch),
    'courses', (
      select coalesce(json_agg(json_build_object(
        'id', o.id, 'name', c.name, 'term_id', o.term_id, 'kind', o.kind,
        'chosen', e.taking is not null,
        'taking', coalesce(e.taking, o.kind = 'core')
      ) order by c.name), '[]')
      from me
      join public.course_offerings o on o.batch = me.batch
      join public.courses c on c.id = o.course_id
      left join public.enrollments e on e.offering_id = o.id and e.user_id = me.id)
  )
$$;

-- The catalogue row for a name, created if it's new.
create function private.course_named(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  clean text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  key text := regexp_replace(lower(clean), '[^a-z0-9+#]+', '', 'g');
  found_id uuid;
begin
  if char_length(clean) not between 2 and 60 or key = '' then
    raise exception 'Give the course a name (2 to 60 characters).';
  end if;
  insert into public.courses (name) values (clean) on conflict (name_key) do nothing;
  select id into found_id from public.courses where name_key = key;
  return found_id;
end
$$;

-- Admins add a course to one of their batch's terms. If it's already there, returns that one.
create function public.add_course(p_name text, p_term bigint, p_kind text default 'core') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  b text := private.admin_batch();
  course uuid;
  offering uuid;
begin
  if b is null then
    raise exception 'Only an admin can add courses.';
  end if;
  if not exists (select 1 from public.terms where id = p_term and batch = b) then
    raise exception 'Pick one of your batch''s terms.';
  end if;
  course := private.course_named(p_name);
  insert into public.course_offerings (course_id, term_id, batch, kind) values (course, p_term, b, p_kind)
  on conflict (term_id, course_id) do nothing;
  select id into offering from public.course_offerings where term_id = p_term and course_id = course;
  return offering;
end
$$;

create function private.offering_i_run(p_offering uuid) returns public.course_offerings
language plpgsql security definer set search_path = '' as $$
declare
  o public.course_offerings;
begin
  select * into o from public.course_offerings where id = p_offering and batch = private.admin_batch() for update;
  if o.id is null then
    raise exception 'That course was already removed, or only an admin can do this.';
  end if;
  return o;
end
$$;

-- Admins: fix a course's name, term or type. Giving it the name of a course already in that term
-- merges the two: posts and people move over. The catalogue row itself is never renamed, because
-- other batches share it. Returns the course that's left.
create function public.update_course(p_offering uuid, p_name text, p_term bigint, p_kind text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  o public.course_offerings := private.offering_i_run(p_offering);
  course uuid;
  into_id uuid;
begin
  if not exists (select 1 from public.terms where id = p_term and batch = o.batch) then
    raise exception 'Pick one of your batch''s terms.';
  end if;
  course := private.course_named(p_name);
  select id into into_id from public.course_offerings
   where term_id = p_term and course_id = course and id <> o.id for update;

  if into_id is null then
    update public.course_offerings set course_id = course, term_id = p_term, kind = p_kind where id = o.id;
    return o.id;
  end if;

  perform set_config('due.merging', 'on', true); -- the posts aren't news to anyone
  update public.posts set offering_id = into_id where offering_id = o.id;
  perform set_config('due.merging', '', true);
  insert into public.enrollments (user_id, offering_id, taking)
  select e.user_id, into_id, e.taking from public.enrollments e where e.offering_id = o.id
  on conflict (user_id, offering_id) do update set taking = public.enrollments.taking or excluded.taking;
  delete from public.course_offerings where id = o.id;
  return into_id;
end
$$;

-- Admins: remove a course nobody has posted under.
create function public.remove_course(p_offering uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.offering_i_run(p_offering);
  if exists (select 1 from public.posts where offering_id = p_offering and status = 'approved') then
    raise exception 'Deadlines are posted under this course. To merge it into another one, rename it to match.';
  end if;
  delete from public.course_offerings where id = p_offering; -- waiting posts become general posts
end
$$;

-- Admins: set a term's real dates. Terms never overlap: the one before is cut short if needed, and
-- later ones move back (keeping their length) only as far as they have to.
create function public.set_term_dates(p_term bigint, p_starts date, p_ends date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.terms;
  t public.terms;
  free date := p_ends + 1; -- first day the next term can start
begin
  select * into me from public.terms where id = p_term and batch = private.admin_batch();
  if me.id is null then
    raise exception 'Only an admin can change term dates.';
  end if;
  if p_ends <= p_starts then
    raise exception 'The term has to end after it starts.';
  end if;
  if exists (select 1 from public.terms where batch = me.batch and number < me.number and starts_on >= p_starts - 1) then
    raise exception 'Term % has to start before this one.', me.number - 1;
  end if;

  update public.terms set ends_on = p_starts - 1 where batch = me.batch and number < me.number and ends_on >= p_starts;
  update public.terms set starts_on = p_starts, ends_on = p_ends where id = me.id;
  for t in select * from public.terms where batch = me.batch and number > me.number order by number loop
    exit when t.starts_on >= free;
    update public.terms set starts_on = free, ends_on = free + (t.ends_on - t.starts_on) where id = t.id;
    free := free + (t.ends_on - t.starts_on) + 1;
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------
revoke execute on function
  private.seed_terms(text), private.batch_added(), private.can_see(uuid, text, text, uuid),
  private.posts_check_course(), private.posts_touch_course(), private.course_named(text), private.offering_i_run(uuid)
  from public;
revoke execute on function
  public.feed_posts(uuid, text, boolean, int), public.post_recipients(bigint),
  public.my_posts(text, boolean, int), public.my_courses(), public.add_course(text, bigint, text),
  public.update_course(uuid, text, bigint, text), public.remove_course(uuid),
  public.set_term_dates(bigint, date, date)
  from public, anon, authenticated;
grant execute on function public.feed_posts(uuid, text, boolean, int), public.post_recipients(bigint) to service_role;
grant execute on function
  public.my_posts(text, boolean, int), public.my_courses(), public.add_course(text, bigint, text),
  public.update_course(uuid, text, bigint, text), public.remove_course(uuid),
  public.set_term_dates(bigint, date, date)
  to authenticated;
