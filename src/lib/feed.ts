// Private calendar feed: signed tokens and iCalendar output. No imports from the app so it can be tested on its own.
import { createHmac, timingSafeEqual } from "node:crypto";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const b64 = (b: Buffer) => b.toString("base64url");

/** The signing key: DUE_FEED_SECRET if set, otherwise derived from the service-role key. */
export function feedKey(env: Record<string, string | undefined> = process.env): Buffer {
  const secret = env.DUE_FEED_SECRET;
  if (secret) return Buffer.from(secret);
  const base = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base) throw new Error("No key to sign feed links with");
  return createHmac("sha256", base).update("due-feed:v1:key").digest();
}

function mac(key: Buffer, userId: string) {
  return createHmac("sha256", key).update("due-feed:v1:" + userId).digest();
}

/** `<base64url(user id)>.<base64url(HMAC)>` */
export function signFeedToken(userId: string, key: Buffer): string {
  return `${b64(Buffer.from(userId))}.${b64(mac(key, userId))}`;
}

/** The user id if the token is genuine, else null. */
export function verifyFeedToken(token: string, key: Buffer): string | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const userId = Buffer.from(parts[0], "base64url").toString();
  if (!UUID.test(userId)) return null;
  const given = Buffer.from(parts[1], "base64url");
  const want = mac(key, userId);
  return given.length === want.length && timingSafeEqual(given, want) ? userId : null;
}

/** Escapes TEXT values per RFC 5545. */
export function icsEscape(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n");
}

/** Folds a line to at most 75 octets, continuing with a space, without splitting a UTF-8 character. */
export function icsFold(line: string): string {
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  let limit = 75;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (bytes + n > limit) {
      out.push(cur);
      cur = "";
      bytes = 0;
      limit = 74; // the leading space counts
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export type FeedItem = { id: string; title: string; url: string; due_at: string; note?: string | null };

/** The whole calendar. Each deadline is a 15 minute event starting at the due time. */
export function buildCalendar(items: FeedItem[], now = new Date()): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Due//Deadlines//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Due deadlines",
    "REFRESH-INTERVAL;VALUE=DURATION:PT15M",
    "X-PUBLISHED-TTL:PT15M",
  ];
  for (const it of items) {
    const start = new Date(it.due_at);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${it.id}@due-sst.vercel.app`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART:${stamp(start)}`,
      `DTEND:${stamp(new Date(start.getTime() + 15 * 60_000))}`,
      `SUMMARY:${icsEscape(it.title)}`,
      `DESCRIPTION:${icsEscape(it.note ? `${it.url}\n${it.note}` : it.url)}`,
      `URL:${it.url}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(icsFold).join("\r\n") + "\r\n";
}
