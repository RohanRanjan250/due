import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { WHOLE_BATCH } from "@/lib/groups";
import { sendToUsers, type PushMessage } from "@/lib/push";
import { formatDeadline } from "@/lib/time";
import type { Post } from "@/lib/types";

// Called by Supabase (pg_net) whenever notifications are queued, and every 5 minutes as a retry.
export const dynamic = "force-dynamic";
export const maxDuration = 60;
/** Stop taking new events after this long, so a claimed one always has time to finish. */
const STOP_CLAIMING_MS = 30_000;

type Event = { id: number; kind: string; post_id: string; prev_audience?: string | null };

/** The data, or an error. A failed read must not look like "nobody to notify": the event would be marked sent. */
function must<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data;
}

/** Every row of a query, 1000 at a time (Supabase returns at most 1000 per request). */
async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const got = must(await page(rows.length, rows.length + 999)) ?? [];
    rows.push(...got);
    if (got.length < 1000) return rows;
  }
}

/** Quiet hours, 1 AM to 7 AM in India: routine reminders are skipped and everything else arrives silently. */
function isQuietHours(now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(now));
  return hour >= 1 && hour < 7;
}

function message(kind: string, p: Post): PushMessage | null {
  const due = p.deadline ? `due ${formatDeadline(p.deadline)}` : "deadline TBA";
  const tag = `${p.id}:${kind}`;
  switch (kind) {
    case "submitted":
      return { title: "New post to review", body: `${p.title} · by ${p.author_name ?? "someone"}`, url: "/admin", tag };
    case "approved":
    case "audience_added": // a live post now reaches more people: it's new to them
      return {
        title: p.audience === "bits" ? "📌 New BITS assignment" : p.audience && p.audience !== "all" ? `📌 New deadline · Group ${p.audience}` : "📌 New deadline",
        body: `${p.title} · ${due}`,
        url: `/?post=${p.id}`,
        tag,
      };
    case "rejected":
      return {
        title: "Your post wasn't approved",
        body: p.reject_reason ? `${p.title}: ${p.reject_reason}` : p.title,
        url: "/mine",
        tag,
      };
    case "deadline_set":
      return { title: "Deadline announced", body: `${p.title} · ${due}`, url: `/?post=${p.id}`, tag };
    case "deadline_changed":
      return { title: "Deadline changed", body: `${p.title} · now ${due}`, url: `/?post=${p.id}`, tag };
    case "reminder_24h":
      return { title: "Due in 24 hours", body: `${p.title} · ${formatDeadline(p.deadline)}`, url: `/?post=${p.id}`, tag };
    case "reminder": {
      // Every 3 hours during the last 24.
      const hours = p.deadline ? Math.max(1, Math.round((new Date(p.deadline).getTime() - Date.now()) / 3600e3)) : 0;
      return { title: `${hours <= 3 ? "⏰ " : ""}Due in ${hours} ${hours === 1 ? "hour" : "hours"}`, body: `${p.title} · ${formatDeadline(p.deadline)}`, url: `/?post=${p.id}`, tag: `${p.id}:reminder` };
    }
    case "reminder_2h":
      return { title: "⏰ Due in 2 hours", body: `${p.title} · ${formatDeadline(p.deadline)}`, url: `/?post=${p.id}`, tag };
    default:
      return null;
  }
}

export async function POST(request: NextRequest) {
  const secret = process.env.DISPATCH_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const quiet = isQuietHours();
  let processed = 0;
  let devices = 0;
  const started = Date.now();

  while (Date.now() - started < STOP_CLAIMING_MS) {
    // A few at a time: claimed events that don't get their turn have to wait for a retry.
    const { data: events, error } = await admin.rpc("claim_outbox", { max_rows: 5 });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!events?.length) break;

    for (const ev of events as Event[]) {
      try {
        const post = must(await admin.from("posts").select("*").eq("id", ev.post_id).maybeSingle<Post>());
        const msg = post && message(ev.kind, post);
        if (msg && ev.kind === "audience_added") msg.tag = `${post.id}:approved`;
        // Skip stale events: e.g. a reminder for a post that was un-approved meanwhile.
        const stillRelevant = post && (ev.kind === "submitted" || ev.kind === "rejected" || post.status === "approved");
        // Widening an already-closed deadline isn't news to anyone.
        const closed = ev.kind === "audience_added" && !!post?.deadline && new Date(post.deadline).getTime() < Date.now();

        // Quiet hours: drop routine reminders (the next 3-hour one comes after 7 AM),
        // but always send the last one when the deadline is 3 hours or less away.
        const hoursLeft = post?.deadline ? (new Date(post.deadline).getTime() - Date.now()) / 3600e3 : Infinity;
        const skipForQuiet = quiet && ev.kind.startsWith("reminder") && hoursLeft > 3;
        if (msg && quiet) msg.silent = true;
        // A reminder that reaches a phone after the deadline is just noise.
        if (msg && ev.kind.startsWith("reminder") && Number.isFinite(hoursLeft)) msg.ttl = Math.floor(hoursLeft * 3600);

        if (post && msg && stillRelevant && !closed && !skipForQuiet) {
          let audience: string[] = [];
          if (ev.kind === "submitted") {
            const admins = must(await admin.from("profiles").select("id").eq("role", "admin").eq("batch", post.batch)) ?? [];
            audience = admins.map((r) => r.id as string).filter((id) => id !== post.author_id);
          } else if (ev.kind === "rejected") {
            audience = post.author_id ? [post.author_id] : [];
          } else {
            // Everyone in the batch, or only the post's group.
            const people = await all<{ id: string; group_name: string | null }>((from, to) => {
              let who = admin.from("profiles").select("id, group_name").eq("batch", post.batch);
              if (post.audience && !WHOLE_BATCH.includes(post.audience)) who = who.eq("group_name", post.audience);
              return who.order("id").range(from, to);
            });
            // Widened from one group: everyone in that group already had it.
            const had = ev.kind === "audience_added" ? ev.prev_audience : null;
            audience = people.filter((r) => !had || r.group_name !== had).map((r) => r.id);
            // Reminders skip people who've marked it done.
            if (ev.kind.startsWith("reminder")) {
              const done = await all<{ user_id: string }>((from, to) =>
                admin.from("post_done").select("user_id").eq("post_id", post.id).order("user_id").range(from, to),
              );
              const skip = new Set(done.map((r) => r.user_id));
              audience = audience.filter((id) => !skip.has(id));
            }
            // Posted for the other group: the author isn't in the audience, but still wants to know it was approved.
            const author = post.author_id;
            if (ev.kind === "approved" && author && author !== post.approved_by && !audience.includes(author)) {
              devices += await sendToUsers(admin, [author], { ...msg, title: "Your post is live", url: "/mine" });
            }
          }
          devices += await sendToUsers(admin, audience, msg);
        }
        await admin.rpc("finish_outbox", { ids: [ev.id] });
      } catch (e) {
        // Left claimed; it will be retried after 2 minutes (up to 5 attempts).
        console.error("dispatch failed for event", ev.id, (e as Error).message);
      }
      processed++;
    }
  }

  return NextResponse.json({ processed, devices });
}
