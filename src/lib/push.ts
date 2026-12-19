import "server-only";
import webpush from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";

export type PushMessage = {
  title: string;
  body: string;
  url: string;
  tag?: string;
  silent?: boolean;
  /** Seconds the push service keeps trying an offline phone. Reminders set it so "Due in 2 hours" never lands after the deadline. */
  ttl?: number;
};

/** A phone's push service that doesn't answer is given up on after this long, so it can't hold up everyone else. */
const PUSH_TIMEOUT_MS = 10_000;
/** Pushes in flight at once. */
const PUSH_CONCURRENCY = 100;

let configured = false;
function configure() {
  if (configured) return;
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT!,
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
    process.env.VAPID_PRIVATE_KEY!,
  );
  configured = true;
}

/** Sends to every device of the given users. Expired devices are removed. Returns devices reached. */
export async function sendToUsers(admin: SupabaseClient, userIds: string[], msg: PushMessage): Promise<number> {
  if (userIds.length === 0) return 0;
  configure();

  // The ids go in the URL: ~500 of them overflow the request headers and the whole send fails. 100 per query.
  const subs: { endpoint: string; p256dh: string; auth: string }[] = [];
  for (let i = 0; i < userIds.length; i += 100) {
    const { data, error } = await admin
      .from("push_subscriptions")
      .select("endpoint, p256dh, auth")
      .in("user_id", userIds.slice(i, i + 100));
    if (error) throw new Error(error.message);
    subs.push(...(data ?? []));
  }

  const { ttl, ...shown } = msg;
  const payload = JSON.stringify(shown);
  const dead: string[] = [];
  let sent = 0;

  const queue = subs.values();
  const worker = async () => {
    for (const s of queue) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
          TTL: Math.max(60, Math.min(ttl ?? 86_400, 86_400)),
          urgency: "high",
          timeout: PUSH_TIMEOUT_MS,
        });
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) dead.push(s.endpoint);
        else console.error("push failed", code, (e as Error).message);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PUSH_CONCURRENCY, subs.length) }, worker));

  for (let i = 0; i < dead.length; i += 20) await admin.from("push_subscriptions").delete().in("endpoint", dead.slice(i, i + 20));
  return sent;
}
