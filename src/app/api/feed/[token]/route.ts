import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { courseName, POST_FIELDS } from "@/lib/courses";
import { buildCalendar, feedKey, verifyFeedToken } from "@/lib/feed";
import type { Post } from "@/lib/types";

// Private read-only feed of one person's upcoming deadlines. The token in the URL is the only credential.
export const dynamic = "force-dynamic";

const notFound = () => new NextResponse(null, { status: 404 });

export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let userId: string | null;
  try {
    userId = verifyFeedToken(token.replace(/\.ics$/i, ""), feedKey());
  } catch {
    return notFound();
  }
  if (!userId) return notFound();

  const db = createAdminClient();
  const { data: profile } = await db.from("profiles").select("email, batch").eq("id", userId).maybeSingle();
  if (!profile) return notFound();
  // Batches come from the email (name.24bcs10155@sst.scaler.com); it must still agree with the profile.
  const emailBatch = String(profile.email).match(/\.([0-9]{2}[a-z]+)[0-9]+@sst\.scaler\.com$/)?.[1];
  if (!emailBatch || emailBatch !== profile.batch) return notFound();

  const { data, error } = await db.rpc("feed_posts", { p_user: userId, p_scope: "calendar" }).select(POST_FIELDS);
  if (error) return new NextResponse(null, { status: 500 });
  const posts = (data ?? []) as unknown as Post[];
  const { data: done } = posts.length ? await db.from("post_done").select("post_id").eq("user_id", userId) : { data: [] };
  const doneIds = new Set((done ?? []).map((d) => d.post_id as string));
  const items = posts
    .filter((p) => !doneIds.has(p.id))
    .map((p) => ({ id: p.id, title: p.title, url: p.url, note: [courseName(p), p.note].filter(Boolean).join("\n") || null, due_at: new Date(p.deadline!).toISOString() }));

  const headers = { "Cache-Control": "private, max-age=300" };
  if (request.nextUrl.searchParams.get("format") === "json") {
    return NextResponse.json(
      items.map(({ id, title, url, due_at }) => ({ id, title, url, due_at })),
      { headers },
    );
  }
  return new NextResponse(buildCalendar(items), {
    headers: { ...headers, "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="due.ics"' },
  });
}
