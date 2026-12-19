// Runs every migration against an in-memory Postgres (PGlite) with stand-ins for
// Supabase auth/roles/pg_net/pg_cron, and checks the access rules and notification events.
// Run: npm run test:db
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../migrations", import.meta.url));
const db = new PGlite();
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? "PASS " : "FAIL ") + msg); if (!cond) fails++; };
const q = async (sql, params) => (await db.query(sql, params)).rows;
const as = async (uid, sql, params) => {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ""}', false);`);
  if (uid) await db.exec("set role authenticated");
  try { return await q(sql, params); } finally { await db.exec("reset role"); }
};
const err = async (fn) => { try { await fn(); return null; } catch (e) { await db.exec("reset role"); return e.message; } };

// Supabase stand-ins
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create role service_role nologin bypassrls; create role supabase_auth_admin nologin;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  create schema extensions; create schema net; create schema cron;
  create table net.calls (url text, headers jsonb);
  grant usage on schema net to public; grant insert on net.calls to public;
  create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds int) returns bigint
    language sql as $$ insert into net.calls values (url, headers); select 1::bigint $$;
  create table cron.jobs (name text, sched text, cmd text);
  create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.jobs values (n, s, c); select 1::bigint $$;
`);
for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
  const sql = readFileSync(`${dir}/${f}`, "utf8").replace(/create extension[^;]*;/g, "");
  await db.exec(sql);
}
console.log("migrations applied");

const signup = (email, name = "X") =>
  q("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, { full_name: name }]).then(r => r[0].id);

// --- sign-in rules
const admin = await signup("snehangshu.24bcs10155@sst.scaler.com", "Snehangshu Roy");
const f1 = await signup("Amit.24bcs10001@sst.scaler.com", "Amit");
const f2 = await signup("riya.24bcs10002@sst.scaler.com", "Riya");
ok((await err(() => signup("x.25bcs10001@sst.scaler.com"))) !== null, "25bcs rejected");
ok((await err(() => signup("someone@sst.scaler.com"))) !== null, "no-batch email rejected");
ok((await err(() => signup("a.24bcs1@gmail.com"))) !== null, "gmail rejected");
ok((await err(() => signup("a.24bcs1@sst.scaler.com.evil.com"))) !== null, "lookalike domain rejected");
const hookBad = (await q("select public.hook_before_user_created($1) r", [{ user: { email: "x.26bcs1@sst.scaler.com" } }]))[0].r;
const hookGood = (await q("select public.hook_before_user_created($1) r", [{ user: { email: "y.24bcs1@sst.scaler.com" } }]))[0].r;
ok(hookBad.error?.http_code === 403 && JSON.stringify(hookGood) === "{}", "auth hook allows 24bcs, blocks 26bcs");
const profs = await q("select email, batch, role from public.profiles order by email");
ok(profs.find(p => p.email.startsWith("snehangshu")).role === "admin", "admin seeded by email");
ok(profs.find(p => p.email.startsWith("amit")).role === "user" && profs.every(p => p.batch === "24bcs"), "friends are users in 24bcs, email lowercased");

// --- profiles
ok((await as(f1, "select * from public.profiles")).length === 1, "user sees only own profile");
ok((await as(admin, "select * from public.profiles")).length === 3, "admin sees all profiles");
await as(f1, "update public.profiles set role = 'admin' where id = auth.uid()");
ok((await q("select role from public.profiles where id = $1", [f1]))[0].role === "user", "user can't make self admin");

// --- private schema
ok((await err(() => as(f1, "select * from private.outbox"))) !== null, "user can't read outbox");
ok((await err(() => as(f1, "select * from private.allowed_batches"))) !== null, "user can't read allowed batches");
ok((await err(() => as(f1, "insert into private.allowed_batches values ('25bcs')"))) !== null, "user can't add a batch");
ok((await err(() => as(f1, "select private.enqueue_reminders()"))) !== null, "user can't run reminder job");

// --- submitting
const p1 = (await as(f1, `insert into public.posts (title, url, deadline, status, author_id, batch)
  values ('  DSA Assignment 4 ', 'https://forms.gle/abc', now() + interval '3 days', 'approved', '${f2}', '25bcs') returning *`))[0];
ok(p1.status === "pending" && p1.author_id === f1 && p1.batch === "24bcs" && p1.author_name === "Amit", "client can't spoof status/author/batch");
ok(p1.title === "DSA Assignment 4", "title trimmed");
ok((await err(() => as(f1, "insert into public.posts (title, url) values ('x', 'javascript:alert(1)')"))) !== null, "non-http link rejected");
ok((await err(() => as(f1, "insert into public.posts (title, url) values ('', 'https://a.b')"))) !== null, "empty title rejected");
ok((await err(() => db.exec("set role anon; insert into public.posts (title, url, batch) values ('x','https://a.b','24bcs')"))) !== null, "anon can't post");

ok((await as(f2, "select * from public.posts where id = $1", [p1.id])).length === 0, "others can't see pending post");
ok((await as(f1, "select * from public.posts where id = $1", [p1.id])).length === 1, "author sees own pending post");
ok((await as(admin, "select * from public.posts where id = $1", [p1.id])).length === 1, "admin sees pending post");

await as(f1, "update public.posts set status = 'approved', note = 'edited' where id = $1", [p1.id]);
let row = (await q("select * from public.posts where id = $1", [p1.id]))[0];
ok(row.status === "pending" && row.note === "edited", "author can edit pending content but not approve");
ok((await as(f2, "update public.posts set title = 'hacked' where id = $1 returning id", [p1.id])).length === 0, "others can't edit");

// --- approval
await as(admin, "update public.posts set status = 'approved' where id = $1", [p1.id]);
row = (await q("select * from public.posts where id = $1", [p1.id]))[0];
ok(row.status === "approved" && row.approved_by === admin && row.approved_at, "admin approves");
ok((await as(f2, "select * from public.posts where id = $1", [p1.id])).length === 1, "approved post visible to batch");
ok((await as(f1, "update public.posts set title = 'x' where id = $1 returning id", [p1.id])).length === 0, "author can't edit after approval");
ok((await as(f1, "delete from public.posts where id = $1 returning id", [p1.id])).length === 0, "author can't delete approved post");

// --- rejection
const p2 = (await as(f2, "insert into public.posts (title, url) values ('spam', 'https://x.y') returning id"))[0];
await as(admin, "update public.posts set status = 'rejected', reject_reason = 'Duplicate' where id = $1", [p2.id]);
ok((await as(f2, "select reject_reason from public.posts where id = $1", [p2.id]))[0].reject_reason === "Duplicate", "author sees reject reason");
ok((await as(f2, "delete from public.posts where id = $1 returning id", [p2.id])).length === 1, "author can delete rejected post");

// --- admin post + TBA flow
const p3 = (await as(admin, "insert into public.posts (title, url) values ('Hackathon form', 'https://h.k') returning *"))[0];
ok(p3.status === "approved", "admin post skips queue");
await as(admin, "update public.posts set deadline = now() + interval '5 days' where id = $1", [p3.id]);
await as(admin, "update public.posts set deadline = now() + interval '6 days' where id = $1", [p3.id]);

const kinds = (await q("select kind from private.outbox order by id")).map(r => r.kind);
ok(JSON.stringify(kinds) === JSON.stringify(["submitted", "approved", "approved", "deadline_set", "deadline_changed"]),
  "outbox events: " + kinds.join(","));

// --- reminders: every 3 hours in the last 24
const p4 = (await as(admin, "insert into public.posts (title, url, deadline) values ('Soon', 'https://s.o', now() + interval '5 hours') returning *"))[0];
ok(p4.last_reminder_slot === 6, "post due in 5h starts at the 6h slot (no instant reminder)");
await db.exec("alter table public.posts disable trigger posts_reminder_slot");
await q(`update public.posts set deadline = now() + interval '23 hours', last_reminder_slot = null where id = $1`, [p1.id]);
await q(`update public.posts set deadline = now() + interval '170 minutes', last_reminder_slot = 6 where id = $1`, [p4.id]);
await db.exec("alter table public.posts enable trigger posts_reminder_slot");
await db.exec("delete from private.outbox");
ok((await q("select private.enqueue_reminders() n"))[0].n === 2, "two reminders queued");
ok((await q("select private.enqueue_reminders() n"))[0].n === 0, "same slot never queued twice");
const rk = await q("select kind from private.outbox");
const slots = await q("select id, last_reminder_slot s from public.posts where id in ($1, $2)", [p1.id, p4.id]);
ok(rk.every(r => r.kind === "reminder") && slots.find(r => r.id === p1.id).s === 24 && slots.find(r => r.id === p4.id).s === 3, "slots 24h and 3h");
await db.exec("alter table public.posts disable trigger posts_reminder_slot");
await q(`update public.posts set deadline = now() + interval '20 hours 30 minutes' where id = $1`, [p1.id]);
await db.exec("alter table public.posts enable trigger posts_reminder_slot");
ok((await q("select private.enqueue_reminders() n"))[0].n === 1 && (await q("select last_reminder_slot s from public.posts where id = $1", [p1.id]))[0].s === 21, "3 hours later: next reminder at 21h");
await as(f1, "update public.posts set last_reminder_slot = 0 where id = $1", [p1.id]);
ok((await q("select last_reminder_slot s from public.posts where id = $1", [p1.id]))[0].s === 21, "users can't touch reminder state");
await as(admin, "update public.posts set deadline = now() + interval '4 days' where id = $1", [p1.id]);
ok((await q("select last_reminder_slot s from public.posts where id = $1", [p1.id]))[0].s === null, "moving a deadline resets reminders");

// --- dispatch plumbing
ok((await q("select count(*)::int n from net.calls"))[0].n === 0, "no ping before config is set");
await q("insert into private.config values ('dispatch_url', 'https://due.test/api/dispatch'), ('dispatch_secret', 's3cret')");
await as(f1, "insert into public.posts (title, url) values ('ping me', 'https://p.m')");
const calls = await q("select * from net.calls");
ok(calls.length === 1 && calls[0].headers.Authorization === "Bearer s3cret", "outbox insert pings dispatcher");
ok((await err(() => as(f1, "select * from public.claim_outbox(10)"))) !== null, "user can't claim outbox");
await db.exec("set role service_role");
const claimed = await q("select * from public.claim_outbox(10)");
const again = await q("select * from public.claim_outbox(10)");
await q("select public.finish_outbox($1)", [claimed.map(c => c.id)]);
await db.exec("reset role");
ok(claimed.length === 6 && again.length === 0, `service role claims each event once (${claimed.length})`);
ok((await q("select count(*)::int n from private.outbox where sent_at is null"))[0].n === 0, "finished events marked sent");
await db.exec("select private.tick()");
ok((await q("select count(*)::int n from cron.jobs"))[0].n === 1, "cron job scheduled");

// --- push subscriptions
await as(f1, "select public.save_push_subscription('https://push/1', 'k', 'a')");
await as(f2, "select public.save_push_subscription('https://push/1', 'k2', 'a2')");
ok((await as(f1, "select * from public.push_subscriptions")).length === 0, "shared device moves to latest user");
ok((await as(f2, "select * from public.push_subscriptions")).length === 1, "user sees own device");
ok((await err(() => as(f1, "insert into public.push_subscriptions values ('https://push/2', $1, 'k', 'a')", [f2]))) !== null, "can't register device for someone else");

// --- groups (24bcs is split into A and B)
const meF1 = (await as(f1, "select public.me() m"))[0].m;
ok(JSON.stringify(meF1.groups) === '["A","B"]' && meF1.group_name === null, "new user has no group and is offered A/B");
ok((await err(() => as(f1, "select public.set_my_group('C')"))) !== null, "can't pick a group that doesn't exist");
await as(f1, "select public.set_my_group('B')");
ok((await as(f1, "select public.me() m"))[0].m.group_name === "B", "user picks group B");
ok((await err(() => as(null, "select public.set_my_group('A')"))) !== null, "signed-out can't pick a group");
ok((await as(f2, "select group_name from public.profiles where id = $1", [f1])).length === 0, "can't read other people's groups");
await (err(() => as(f1, "update public.profiles set group_name = 'Z' where id = $1", [f1])));
ok((await q("select group_name from public.profiles where id = $1", [f1]))[0].group_name === "B", "can't write own profile directly");
ok((await as(f1, "insert into public.posts (title, url, audience) values ('Group B lab', 'https://g.b', 'B') returning audience"))[0].audience === "B", "post for one group");
ok((await as(f1, "insert into public.posts (title, url) values ('All', 'https://g.a') returning audience"))[0].audience === "all", "audience defaults to everyone");
ok((await err(() => as(f1, "insert into public.posts (title, url, audience) values ('x', 'https://g.c', 'C')"))) !== null, "unknown group rejected");
ok((await as(f1, "insert into public.posts (title, url, audience) values ('blank', 'https://g.d', '') returning audience"))[0].audience === "all", "blank audience means everyone");

// --- BITS + done
ok((await as(f1, "insert into public.posts (title, url, audience) values ('BITS quiz', 'https://b.q', 'bits') returning audience"))[0].audience === "bits", "BITS assignment allowed");
await as(f1, "insert into public.post_done (post_id) values ($1)", [p1.id]);
ok((await as(f1, "select * from public.post_done")).length === 1, "user marks a deadline done");
ok((await as(f2, "select * from public.post_done")).length === 0, "can't see others' done marks");
ok((await err(() => as(f2, "insert into public.post_done (user_id, post_id) values ($1, $2)", [f1, p3.id]))) !== null, "can't mark done for someone else");
await as(f1, "delete from public.post_done where post_id = $1", [p1.id]);
ok((await as(f1, "select * from public.post_done")).length === 0, "user un-marks done");

// --- widening a live post's audience notifies only the newly included people
await db.exec("delete from private.outbox");
const g = (await as(admin, "insert into public.posts (title, url, audience) values ('Group A lab', 'https://a.l', 'A') returning *"))[0];
await db.exec("delete from private.outbox");
await as(admin, "update public.posts set audience = 'all' where id = $1", [g.id]);
await as(admin, "update public.posts set audience = 'bits' where id = $1", [g.id]);
await as(admin, "update public.posts set audience = 'B' where id = $1", [g.id]);
await as(admin, "update public.posts set audience = 'A' where id = $1", [g.id]);
const aud = await q("select kind, prev_audience from private.outbox order by id");
ok(JSON.stringify(aud) === JSON.stringify([{ kind: "audience_added", prev_audience: "A" }, { kind: "audience_added", prev_audience: "B" }]),
  "A->all and B->A queue audience_added; all->bits and bits->B add nobody: " + JSON.stringify(aud));
await db.exec("set role service_role");
const cl = await q("select * from public.claim_outbox(10)");
await db.exec("reset role");
ok(cl.length === 2 && cl.map((c) => c.prev_audience).sort().join() === "A,B", "claim_outbox hands the dispatcher prev_audience " + JSON.stringify(cl));
const pend = (await as(f1, "insert into public.posts (title, url, audience) values ('pending A', 'https://p.a', 'A') returning *"))[0];
await db.exec("delete from private.outbox");
await as(admin, "update public.posts set audience = 'all' where id = $1", [pend.id]);
ok((await q("select count(*)::int n from private.outbox"))[0].n === 0, "changing a pending post's audience sends nothing");

// --- admins only run their own batch
await q("insert into private.allowed_batches (batch) values ('25bcs')");
await q("insert into private.admin_emails (email) values ('boss.25bcs10001@sst.scaler.com')");
const boss25 = await signup("boss.25bcs10001@sst.scaler.com", "Boss");
const secret = (await as(f1, "insert into public.posts (title, url) values ('24 only', 'https://2.4') returning id"))[0];
ok((await as(boss25, "select id from public.posts")).length === 0, "another batch's admin can't see this batch's posts");
ok((await as(boss25, "select email from public.profiles")).length === 1, "another batch's admin can't read this batch's emails");
ok((await as(boss25, "update public.posts set status = 'approved' where id = $1 returning id", [secret.id])).length === 0, "another batch's admin can't approve");
ok((await as(boss25, "delete from public.posts where id = $1 returning id", [secret.id])).length === 0, "another batch's admin can't delete");
ok((await as(admin, "select id from public.posts where id = $1", [secret.id])).length === 1, "this batch's admin still can");

// --- edits during review, and corrections to closed posts
const stamp = async () => (await q("select updated_at::text u from public.posts where id = $1", [secret.id]))[0].u;
const before = await stamp();
await as(f1, "update public.posts set audience = 'B' where id = $1", [secret.id]);
ok((await stamp()) !== before, "changing only the audience moves updated_at");
await as(admin, "update public.posts set status = 'approved', deadline = now() + interval '3 days' where id = $1", [secret.id]);
await db.exec("delete from private.outbox");
await as(admin, "update public.posts set deadline = now() - interval '1 day' where id = $1", [secret.id]);
ok((await q("select 1 from private.outbox")).length === 0, "moving a deadline into the past notifies nobody");
await as(admin, "update public.posts set deadline = now() + interval '2 days' where id = $1", [secret.id]);
ok((await q("select kind from private.outbox"))[0]?.kind === "deadline_changed", "reopening a closed post notifies");

// --- terms: 16 per batch, created with the batch
const courses = async (u) => (await as(u, "select public.my_courses() c"))[0].c;
const mc = await courses(f1);
ok(mc.terms.length === 16 && mc.terms[0].number === 1 && mc.terms[0].starts_on === "2024-07-01" && mc.terms[15].ends_on === "2028-06-30", "24bcs has terms 1 to 16, July 2024 to June 2028");
const during = async (b) => (await q("select number n from public.terms where batch = $1 and date '2026-12-20' between starts_on and ends_on", [b])).map((r) => r.n).join();
ok((await during("24bcs")) === "10" && (await during("25bcs")) === "6", "in December 2026, 24bcs is in Term 10 and 25bcs (opened later) in Term 6");
const term = mc.terms.find((t) => t.state === "ongoing");
const nextTerm = mc.terms[mc.terms.indexOf(term) + 1];
const term25 = (await courses(boss25)).terms.find((t) => t.state === "ongoing");

// --- term dates
const setDates = (u, n, a, b) => as(u, "select public.set_term_dates((select id from public.terms where batch = '24bcs' and number = $1), $2, $3)", [n, a, b]);
const dates = async (n) => (await q("select starts_on || ' ' || ends_on d from public.terms where batch = '24bcs' and number = $1", [n]))[0].d;
ok((await err(() => as(f1, "select public.set_term_dates($1, '2027-01-01', '2027-02-01')", [term.id]))) !== null, "students can't change term dates");
ok((await err(() => as(boss25, "select public.set_term_dates($1, '2027-01-01', '2027-02-01')", [term.id]))) !== null, "another batch's admin can't either");
await db.exec("begin");
await setDates(admin, 13, "2027-07-05", "2027-10-10");
ok((await dates(13)) === "2027-07-05 2027-10-10" && (await dates(14)) === "2027-10-11 2028-01-10" && (await dates(15)) === "2028-01-11 2028-04-10" && (await dates(12)) === "2027-04-01 2027-06-30", "a longer term moves the later ones back, keeping their length");
await setDates(admin, 13, "2027-06-20", "2027-09-01");
ok((await dates(12)) === "2027-04-01 2027-06-19", "starting early cuts the term before short");
ok((await q("select 1 from public.terms a join public.terms b on a.batch = b.batch and a.id < b.id and a.starts_on <= b.ends_on and b.starts_on <= a.ends_on")).length === 0, "terms never overlap");
await db.exec("rollback");
ok(/has to start before/.test(await err(() => setDates(admin, 13, "2027-03-01", "2027-09-01"))), "a term can't start before the previous one");

// --- only admins add courses
const add = async (u, name, t = term.id) => (await as(u, "select public.add_course($1, $2) id", [name, t]))[0].id;
const find = async (u, id) => (await courses(u)).courses.find((c) => c.id === id);
ok(/Only an admin/.test(await err(() => add(f1, "Sneaky"))), "students can't add courses");
ok((await err(() => as(f1, "insert into public.course_offerings (course_id, term_id, batch) select gen_random_uuid(), $1, '24bcs'", [term.id]))) !== null, "not even by writing to the table");
ok((await err(() => add(boss25, "Sneaky", term.id))) !== null, "another batch's admin can't add to this batch");
const dbms = await add(admin, "  Database   Systems ");
ok((await find(f1, dbms)).name === "Database Systems", "an admin's course is there for students, name tidied");
ok((await add(admin, "database-systems")) === dbms, "same name again returns the same course");
ok((await add(admin, "C++")) !== (await add(admin, "C#")), "C++ and C# stay separate");
ok(/2 to 60/.test(await err(() => add(admin, "!"))), "nonsense name rejected");
for (const [fn, args] of [["update_course($1, 'x1', $2)", [dbms, term.id]], ["remove_course($1)", [dbms]]])
  ok((await err(() => as(f1, `select public.${fn}`, args))) !== null && (await err(() => as(boss25, `select public.${fn}`, args))) !== null, `students and other admins can't ${fn.split("(")[0]}`);
ok((await courses(boss25)).courses.length === 0 && (await as(boss25, "select * from public.course_offerings")).length === 0, "batches don't see each other's courses");
const ml = await add(admin, "Machine Learning");
const late = await signup("late.24bcs10009@sst.scaler.com", "Late");
ok((await courses(late)).courses.every((c) => !c.taking) && (await courses(f1)).courses.every((c) => !c.taking), "nobody takes anything until they pick it");

// --- choosing courses
const choose = (u, id, taking) => taking
  ? as(u, "insert into public.enrollments (offering_id) values ($1) on conflict do nothing", [id])
  : as(u, "delete from public.enrollments where offering_id = $1", [id]);
await as(f1, "select public.set_my_group('A')"); await as(f2, "select public.set_my_group('B')"); await as(late, "select public.set_my_group('A')");
for (const u of [admin, f1, f2, late]) await choose(u, dbms, true);
await choose(f1, ml, true);
ok((await find(f1, ml)).taking && !(await find(f2, ml)).taking, "picking is per person");
ok((await as(f2, "select * from public.enrollments where user_id = $1", [f1])).length === 0, "can't see others' choices");
ok((await err(() => as(f2, "insert into public.enrollments (user_id, offering_id) values ($1, $2)", [f1, dbms]))) !== null, "can't choose for someone else");
ok((await err(() => choose(boss25, dbms, true))) !== null, "can't take another batch's course");

// --- the feed and notifications follow the same rule
await db.exec("delete from private.outbox");
const post = async (u, title, offering, extra = "'all', now() + interval '3 days'") =>
  (await as(u, `insert into public.posts (title, url, offering_id, audience, deadline) values ($1, 'https://c.x', $2, ${extra}) returning *`, [title, offering]))[0];
const feed = async (u, everything = false, scope = "upcoming") => (await as(u, "select title from public.my_posts($1, $2)", [scope, everything])).map((r) => r.title);
const mlPost = await post(admin, "ML quiz", ml);
ok((await feed(f1)).includes("ML quiz") && !(await feed(f2)).includes("ML quiz"), "a course's post is shown only to people taking it");
ok((await feed(f2, true)).includes("ML quiz"), "'whole batch' shows it anyway");
ok(!(await feed(boss25, true)).length, "'whole batch' never shows another batch");
const recipients = async (kind) => {
  const ev = (await q("select id from private.outbox where kind = $1 order by id desc limit 1", [kind]))[0];
  return ev ? (await q("select public.post_recipients($1) r", [ev.id]))[0].r.sort() : null;
};
ok((await recipients("approved")).join() === f1, "and only they are notified");
const dbA = await post(admin, "DBMS lab A", dbms, "'A', now() + interval '3 days'");
ok((await recipients("approved")).join() === [admin, f1, late].sort().join(), "course + group: Group A people taking it");
await choose(late, dbms, false);
ok(!(await feed(late)).includes("DBMS lab A") && (await recipients("approved")).join() === [admin, f1].sort().join(), "dropping a course stops its posts and notifications");
const nobody = await signup("nobody.24bcs10010@sst.scaler.com", "Nobody"); // hasn't picked any course
ok((await feed(nobody)).includes("Hackathon form") && (await feed(f2)).includes("Hackathon form"), "posts without a course (all the older ones) still reach everyone");
ok(!(await feed(nobody)).includes("DBMS lab A") && !(await feed(nobody)).includes("ML quiz"), "no course picked: no course posts");
ok((await err(() => as(f1, "select public.feed_posts($1, 'upcoming')", [f2]))) !== null, "can't read someone else's feed");
ok((await err(() => as(f1, "select public.post_recipients(1)"))) !== null, "can't list recipients");
ok((await err(() => post(boss25, "x", dbms))) !== null, "can't post under another batch's course");

// --- moving a live post to another course notifies only the people who are new to it
await db.exec("delete from private.outbox");
await as(admin, "update public.posts set offering_id = $2 where id = $1", [mlPost.id, dbms]);
ok((await recipients("audience_added")).join() === [admin, f2].sort().join(), "ML -> DBMS: only DBMS people who don't take ML");
await as(f1, "insert into public.post_done (post_id) values ($1)", [mlPost.id]);
await q("insert into private.outbox (kind, post_id) values ('reminder', $1)", [mlPost.id]);
ok(!(await recipients("reminder")).includes(f1), "reminders skip people who are done");

// --- changing a waiting post's course counts as an edit
const osId = await add(admin, "Operating Systems");
const osPost = await post(f1, "OS homework", osId);
const seenAt = (await q("select updated_at::text u from public.posts where id = $1", [osPost.id]))[0].u;
await as(f1, "update public.posts set offering_id = null where id = $1", [osPost.id]);
ok((await q("select updated_at::text u from public.posts where id = $1", [osPost.id]))[0].u !== seenAt, "changing the course counts as an edit");
await as(f1, "update public.posts set offering_id = $2 where id = $1", [osPost.id, osId]);
await as(admin, "update public.posts set status = 'approved' where id = $1", [osPost.id]);

// --- renaming, merging, removing
const os2 = await add(admin, "OS");
await choose(late, os2, true);
await db.exec("delete from private.outbox");
const left = (await as(admin, "select public.update_course($1, 'operating systems', $2) id", [os2, term.id]))[0].id;
ok(left === osId && !(await find(f1, os2)) && (await find(late, osId)).taking, "renaming to an existing course merges them, choices kept");
const merged = (await as(admin, "select public.update_course($1, 'Database Systems', $2) id", [osId, term.id]))[0].id;
ok(merged === dbms && (await q("select offering_id o from public.posts where id = $1", [osPost.id]))[0].o === dbms, "merging moves the posts");
ok((await q("select 1 from private.outbox")).length === 0, "and notifies nobody");
ok(/posted under/.test(await err(() => as(admin, "select public.remove_course($1)", [dbms]))), "can't remove a course with live posts");
const oops = await add(admin, "Oops", nextTerm.id);
const oopsPost = await post(f1, "Under oops", oops);
await as(admin, "select public.remove_course($1)", [oops]);
ok(!(await find(f1, oops)) && (await q("select offering_id o from public.posts where id = $1", [oopsPost.id]))[0].o === null, "removing a course turns its waiting posts into general ones");
const shared = await add(boss25, "Database Systems", term25.id);
await as(boss25, "select public.update_course($1, 'DBMS Advanced', $2)", [shared, term25.id]);
ok((await find(f1, dbms)).name === "Database Systems", "renaming in one batch never renames another batch's course");

// --- feedback
await db.exec("delete from private.outbox");
await as(f1, "insert into public.feedback (body) values ($1)", ["  Add a dark mode \n"]);
const fb = (await as(admin, "select * from public.feedback"))[0];
ok(fb.body === "Add a dark mode" && fb.user_id === f1 && fb.batch === "24bcs" && fb.user_name === "Amit", "admin reads feedback, trimmed, with who sent it");
ok((await as(f1, "select * from public.feedback")).length === 0 && (await as(boss25, "select * from public.feedback")).length === 0, "students and other batches' admins can't read it");
ok((await err(() => as(f1, "insert into public.feedback (body, user_id, batch) values ('x', $1, '25bcs')", [f2]))) !== null, "can't send feedback as someone else");
ok((await err(() => as(f1, "insert into public.feedback (body) values ('   ')"))) !== null, "empty feedback rejected");
ok((await err(() => as(admin, "update public.feedback set body = 'edited' where id = $1", [fb.id]))) !== null, "not even an admin can change what was written");
ok((await as(f1, "update public.feedback set resolved_at = now() where id = $1 returning id", [fb.id]).catch(() => [])).length === 0, "students can't tick it off");
ok((await as(admin, "update public.feedback set resolved_at = now() where id = $1 returning id", [fb.id])).length === 1, "an admin can");
await db.exec("reset role; set role service_role");
const fe = await q("select * from public.claim_outbox(10)");
await db.exec("reset role");
ok(fe.length === 1 && fe[0].kind === "feedback" && fe[0].feedback_id === fb.id && fe[0].post_id === null, "it's queued for the admins' phones");
for (let i = 0; i < 9; i++) await as(f1, "insert into public.feedback (body) values ('again')");
ok(/lot of feedback/.test(await err(() => as(f1, "insert into public.feedback (body) values ('spam')"))), "at most 10 a day per person");

console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
