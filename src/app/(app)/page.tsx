import { CoursesBanner } from "@/components/courses-banner";
import { FeedTabs } from "@/components/feed-tabs";
import { PageHead } from "@/components/glass/page-head";
import { HomeView } from "@/components/home-view";
import { NotificationBanner } from "@/components/notifications";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { POST_FIELDS } from "@/lib/courses";
import { getCourses, getMe, getSession } from "@/lib/me";
import { groupOf } from "@/lib/time";
import type { Post } from "@/lib/types";

export default async function Home({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const everything = (await searchParams).view === "batch";
  const { supabase } = await getSession();
  const now = Date.now();

  const [{ profile, isAdmin }, { terms, courses }, { data, error }, { data: doneRows }] = await Promise.all([
    getMe(),
    getCourses(),
    // My group's and my courses' posts; the rule is in the database (private.can_see).
    supabase.rpc("my_posts", { p_scope: "upcoming", p_everything: everything }).select(POST_FIELDS),
    supabase.from("post_done").select("post_id"), // only my own marks (RLS)
  ]);
  if (error) throw new Error(error.message); // not "nothing due this week"
  const doneIds = (doneRows ?? []).map((r) => r.post_id as string);
  const posts = (data ?? []) as unknown as Post[];
  const state = new Map(terms.map((t) => [t.id, t.state]));
  const thisTerm = courses.filter((c) => state.get(c.term_id) === "ongoing");
  const noneThisTerm = thisTerm.length > 0 && !thisTerm.some((c) => c.taking);
  const unpicked = courses.filter((c) => !c.taking && state.get(c.term_id) !== "past").map(({ id, name }) => ({ id, name }));
  const week = posts.filter((p) => !doneIds.includes(p.id) && p.deadline && ["Today", "Tomorrow", "This week"].includes(groupOf(p.deadline, now))).length;
  const first = profile.name?.split(" ")[0] ?? "there";

  return (
    <PullToRefresh>
      <PageHead
        title="Deadlines"
        generate
        subtitle={week === 0 ? `Nothing due this week, ${first}. Enjoy it.` : `${first}, you have ${week} ${week === 1 ? "deadline" : "deadlines"} this week.`}
        right={<FeedTabs active="upcoming" everything={everything} />}
        className="flex-col items-start md:flex-row md:items-end"
      />
      <NotificationBanner />
      <CoursesBanner fresh={unpicked} none={noneThisTerm} />
      <HomeView posts={posts} doneIds={doneIds} isAdmin={isAdmin} now={now} back={everything ? "/?view=batch" : "/"} />
    </PullToRefresh>
  );
}
