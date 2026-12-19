import { notFound } from "next/navigation";
import { FeedbackCard, type Feedback } from "@/components/feedback";
import { PageHead } from "@/components/glass/page-head";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { getMe, getSession } from "@/lib/me";

export const metadata = { title: "Notifications · Due" };

/** Admins: feedback from the batch. */
export default async function Notifications() {
  const { supabase } = await getSession();
  const [{ isAdmin }, { data, error }] = await Promise.all([
    getMe(),
    supabase
      .from("feedback")
      .select("id, user_name, body, created_at, resolved_at")
      .order("resolved_at", { ascending: false, nullsFirst: true }) // open ones first, so the limit never hides them
      .order("created_at", { ascending: false })
      .limit(100)
      .returns<Feedback[]>(),
  ]);
  if (!isAdmin) notFound();
  if (error) throw new Error(error.message);
  const open = data.filter((f) => !f.resolved_at);
  const done = data.filter((f) => f.resolved_at);

  return (
    <PullToRefresh>
      <div className="mx-auto max-w-2xl">
        <PageHead title="Notifications" subtitle="Feedback people send from Settings." />
        {open.length === 0 && <p className="rounded-[22px] border border-dashed border-white/10 px-6 py-12 text-center text-sm text-neutral-400">No new feedback.</p>}
        <div className="flex flex-col gap-3">
          {open.map((f) => (
            <FeedbackCard key={f.id} item={f} />
          ))}
        </div>
        {done.length > 0 && (
          <>
            <h2 className="mt-10 mb-3 px-1 text-sm font-medium text-neutral-500">Done</h2>
            <div className="flex flex-col gap-3">
              {done.map((f) => (
                <FeedbackCard key={f.id} item={f} />
              ))}
            </div>
          </>
        )}
      </div>
    </PullToRefresh>
  );
}
