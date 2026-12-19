import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { courseName, POST_FIELDS } from "@/lib/courses";
import { audienceLabel } from "@/lib/groups";
import { sendToUsers, type PushMessage } from "@/lib/push";
import { formatDeadline } from "@/lib/time";
import type { Post } from "@/lib/types";

// Called by Supabase (pg_net) whenever notifications are queued, and every 5 minutes as a retry.
export const dynamic = "force-dynamic";
export const maxDuration = 60;
/** Stop taking new events after this long, so a claimed one always has time to finish. */
const STOP_CLAIMING_MS = 30_000;

type Event = { id: number; kind: string; post_id: string | null; feedback_id?: string | null };

/** The data, or an error. A failed read must not look like "nobody to notify": the event would be marked sent. */
function must<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data;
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
        title: ["📌 New deadline", courseName(p), audienceLabel(p.audience)].filter(Boolean).join(" · "),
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
  /** A batch's admins, except whoever caused the event. */
  const adminsOf = async (batch: string, except: string | null) =>
    (must(await admin.from("profiles").select("id").eq("role", "admin").eq("batch", batch)) ?? []).map((r) => r.id as string).filter((id) => id !== except);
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
        if (ev.kind === "feedback") {
          const f = must(await admin.from("feedback").select("user_id, user_name, body, batch").eq("id", ev.feedback_id!).maybeSingle());
          if (f) {
            const msg = { title: "New feedback", body: `${f.user_name ?? "Someone"}: ${f.body.slice(0, 140)}`, url: "/notifications", tag: `feedback:${ev.feedback_id}`, silent: quiet };
            devices += await sendToUsers(admin, await adminsOf(f.batch, f.user_id), msg);
          }
          await admin.rpc("finish_outbox", { ids: [ev.id] });
          processed++;
          continue;
        }
        const post = must(await admin.from("posts").select(POST_FIELDS).eq("id", ev.post_id).maybeSingle<Post>());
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
            audience = await adminsOf(post.batch, post.author_id);
          } else if (ev.kind === "rejected") {
            audience = post.author_id ? [post.author_id] : [];
          } else {
            // Decided in the database by the same rule as the feed (private.can_see).
            audience = must(await admin.rpc("post_recipients", { p_event: ev.id })) as string[];
            // Posted for another group or course: the author isn't in the audience, but still wants to know it was approved.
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
