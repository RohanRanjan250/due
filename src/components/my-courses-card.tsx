import Link from "next/link";
import { GlassCard } from "@/components/glass/glass-card";
import { termLabel, type MyCourses, type Term } from "@/lib/courses";

/** Settings: the courses I take now, the ones coming up, and the ones I've finished. */
export function MyCoursesCard({ terms, courses }: MyCourses) {
  const taking = (t: Term) => courses.filter((c) => c.term_id === t.id && c.taking);
  const ongoing = terms.filter((t) => t.state === "ongoing");
  const rows = [...ongoing, ...terms.filter((t) => t.state === "upcoming" && taking(t).length), ...terms.filter((t) => t.state === "past" && taking(t).length).reverse()];

  return (
    <GlassCard>
      <div className="p-5 md:p-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="font-semibold text-neutral-100">Your courses</p>
            <p className="text-sm text-neutral-500">You only get deadlines and reminders for the courses you pick, plus general ones.</p>
          </div>
          <Link href="/courses" className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-white/10 bg-white/[0.04] px-5 text-[15px] font-medium text-neutral-200 hover:bg-white/[0.08]">
            Manage
          </Link>
        </div>
        {rows.map((t) => (
          <div key={t.id} className="mt-5">
            <p className="text-xs font-medium text-neutral-500">
              {termLabel(t)} · {t.state === "ongoing" ? "now" : t.state === "past" ? "done" : "upcoming"}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {taking(t).map((c) => (
                <span key={c.id} className={`max-w-full truncate rounded-full border border-white/10 px-3 py-1 text-sm ${t.state === "ongoing" ? "bg-white/[0.07] text-neutral-100" : "text-neutral-400"}`}>
                  {c.name}
                </span>
              ))}
              {taking(t).length === 0 && <span className="text-sm text-neutral-400">None picked yet. Tap Manage to pick yours.</span>}
            </div>
          </div>
        ))}
      </div>
    </GlassCard>
  );
}
