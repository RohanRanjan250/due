import { DeadlineCard } from "@/components/deadline-card";
import { FeedTabs } from "@/components/feed-tabs";
import { PageHead } from "@/components/glass/page-head";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { getMe, getSession } from "@/lib/me";
import { POST_FIELDS } from "@/lib/courses";
import type { Post } from "@/lib/types";

export const metadata = { title: "Past · Due" };

export default async function Past({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const everything = (await searchParams).view === "batch";
  const { supabase } = await getSession();
  const [{ isAdmin }, { data, error }] = await Promise.all([
    getMe(),
    supabase.rpc("my_posts", { p_scope: "past", p_everything: everything, p_limit: 50 }).select(POST_FIELDS),
  ]);
  if (error) throw new Error(error.message);
  const posts = (data ?? []) as unknown as Post[];
  const back = encodeURIComponent(everything ? "/past?view=batch" : "/past");

  return (
    <PullToRefresh>
      <PageHead title="Deadlines" subtitle="Closed deadlines, newest first." right={<FeedTabs active="past" everything={everything} />} className="flex-col items-start md:flex-row md:items-end" />
      {posts.length === 0 ? (
        <p className="py-16 text-center text-sm text-neutral-500">Deadlines move here once they close.</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:gap-4 lg:grid-cols-3">
          {posts.map((p) => (
            <DeadlineCard key={p.id} post={p} muted editHref={isAdmin ? `/posts/${p.id}/edit?back=${back}` : undefined} />
          ))}
        </div>
      )}
    </PullToRefresh>
  );
}
