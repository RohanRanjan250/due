import test from "node:test";
import assert from "node:assert/strict";
import { signFeedToken, verifyFeedToken, feedKey, icsEscape, icsFold, buildCalendar } from "../src/lib/feed.ts";

const key = feedKey({ DUE_FEED_SECRET: "test-secret" });
const id = "3f2b8c1e-5a4d-4e6f-9a1b-0c2d3e4f5a6b";

test("token round trip", () => {
  const t = signFeedToken(id, key);
  assert.equal(verifyFeedToken(t, key), id);
});

test("token rejects tampering and wrong keys", () => {
  const t = signFeedToken(id, key);
  assert.equal(verifyFeedToken(t, feedKey({ DUE_FEED_SECRET: "other" })), null);
  const [a, b] = t.split(".");
  const other = Buffer.from("3f2b8c1e-5a4d-4e6f-9a1b-0c2d3e4f5a6c").toString("base64url");
  assert.equal(verifyFeedToken(`${other}.${b}`, key), null);
  assert.equal(verifyFeedToken(`${a}.${b.slice(1)}`, key), null);
  assert.equal(verifyFeedToken("garbage", key), null);
  assert.equal(verifyFeedToken(`${Buffer.from("not-a-uuid").toString("base64url")}.${b}`, key), null);
});

test("key falls back to the service-role key", () => {
  assert.notDeepEqual(feedKey({ SUPABASE_SERVICE_ROLE_KEY: "svc" }), feedKey({ DUE_FEED_SECRET: "svc" }));
  assert.throws(() => feedKey({}));
});

test("escaping", () => {
  assert.equal(icsEscape("a,b;c\\d\ne"), "a\\,b\\;c\\\\d\\ne");
});

test("folding keeps lines to 75 octets and unfolds back", () => {
  const long = "SUMMARY:" + "é".repeat(100);
  const folded = icsFold(long);
  for (const l of folded.split("\r\n")) assert.ok(Buffer.byteLength(l) <= 75);
  assert.equal(folded.replace(/\r\n /g, ""), long);
});

test("calendar has one event per item", () => {
  const ics = buildCalendar([{ id, title: "Quiz, 1", url: "https://x.test/a", due_at: "2026-12-20T10:30:00Z", note: "bring pen" }], new Date("2026-12-15T00:00:00Z"));
  assert.match(ics, /UID:3f2b8c1e-5a4d-4e6f-9a1b-0c2d3e4f5a6b@due-sst\.vercel\.app\r\n/);
  assert.match(ics, /DTSTART:20261220T103000Z\r\nDTEND:20261220T104500Z/);
  assert.match(ics, /SUMMARY:Quiz\\, 1/);
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
});
