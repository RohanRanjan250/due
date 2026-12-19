import Link from "next/link";
import { Beam } from "@/components/glass/beam";
import { GlassCard } from "@/components/glass/glass-card";
import type { Post } from "@/lib/types";
import { audienceLabel } from "@/lib/groups";
import { courseTag } from "@/lib/subject";
import { formatDeadline, timeLeft } from "@/lib/time";
import { Countdown } from "./countdown";

function host(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** One deadline as a glass card. The whole card opens the link; `footer` holds actions. */
export function DeadlineCard({
  post,
  editHref,
  footer,
  muted,
  showAuthor = true,
  done,
  onDone,
}: {
  post: Post;
  editHref?: string;
  footer?: React.ReactNode;
  muted?: boolean;
  showAuthor?: boolean;
  done?: boolean;
  onDone?: () => void;
}) {
  const tag = courseTag(post);
  const group = audienceLabel(post.audience);
  const urgent = !muted && !done && !!post.deadline && timeLeft(post.deadline).tone === "urgent";
  const card = (
    <GlassCard className={muted || done ? "opacity-60" : ""} glow={!muted && !done}>
      <div className="relative flex h-full flex-col p-5">
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex min-w-0 items-center gap-2 text-xs font-medium tracking-wide text-neutral-400 uppercase">
            {tag && (
              <>
                <span className="size-2 shrink-0 rounded-full" style={{ background: tag.color, boxShadow: `0 0 10px 1px ${tag.color}` }} />
                <span className="truncate">{tag.label}</span>
              </>
            )}
            {group && <span className="shrink-0 rounded-full border border-white/15 bg-white/[0.06] px-2 py-px text-[10px] tracking-wider text-neutral-300">{group}</span>}
          </span>
          {done ? (
            <span className="inline-flex h-6 items-center gap-1 rounded-full border border-green/30 bg-green/10 px-2.5 text-xs font-medium text-green">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M5 12.5 10 17l9-10" />
              </svg>
              Done
            </span>
          ) : post.deadline && !muted ? (
            <Countdown deadline={post.deadline} />
          ) : !post.deadline ? (
            <span className="inline-flex h-6 items-center rounded-full border border-yellow/30 bg-yellow/10 px-2.5 text-xs font-medium text-yellow">Date TBA</span>
          ) : null}
        </div>

        <h2 className={`mt-3 text-lg leading-snug font-semibold text-neutral-100 ${done ? "line-through decoration-neutral-500" : ""}`}>
          {/* Stretched link: the whole card opens the deadline's link. */}
          <a href={post.url} target="_blank" rel="noopener noreferrer" className="after:absolute after:inset-0 after:rounded-[17px] focus:outline-none">
            {post.title}
          </a>
        </h2>
        <p className="mt-1 text-sm text-neutral-400">{post.deadline ? formatDeadline(post.deadline) : "Date not announced yet"}</p>
        {post.note && <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-neutral-400">{post.note}</p>}

        <div className="mt-auto flex items-center justify-between gap-3 pt-4 text-xs text-neutral-500">
          <span className="inline-flex min-w-0 items-center gap-1">
            <span className="min-w-0 truncate">{host(post.url)}</span>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
              <path d="M7 17 17 7M8 7h9v9" />
            </svg>
            {showAuthor && post.author_name && <span className="min-w-0 truncate">· {post.author_name}</span>}
          </span>
          <span className="relative z-10 -my-1 flex shrink-0 gap-1.5">
            {editHref && (
              <Link href={editHref} className="rounded-full border border-white/10 px-3 py-1 font-medium text-neutral-300 transition-colors hover:bg-white/10">
                Edit
              </Link>
            )}
            {onDone && (
              <button
                type="button"
                onClick={onDone}
                aria-pressed={!!done}
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 font-medium transition-colors ${
                  done ? "border-white/10 text-neutral-400 hover:bg-white/10" : "border-green/30 bg-green/10 text-green hover:bg-green/20"
                }`}
              >
                {done ? (
                  "Undo"
                ) : (
                  <>
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d="M5 12.5 10 17l9-10" />
                    </svg>
                    Done
                  </>
                )}
              </button>
            )}
          </span>
        </div>
        {footer && <div className="relative z-10 mt-4">{footer}</div>}
      </div>
    </GlassCard>
  );
  // Due within 24 hours: a sunset-coloured beam pulses around the card.
  return urgent ? (
    <Beam size="pulse-outside" color="sunset" className="h-full">
      {card}
    </Beam>
  ) : (
    card
  );
}

export function DeadlineCardSkeleton() {
  return (
    <div className="rounded-[22px] border border-sep p-1.5">
      <div className="space-y-3 rounded-[17px] border border-white/[0.06] bg-white/[0.02] p-5">
        <div className="h-3 w-20 animate-pulse rounded bg-white/10" />
        <div className="h-5 w-3/4 animate-pulse rounded bg-white/10" />
        <div className="h-3.5 w-1/3 animate-pulse rounded bg-white/10" />
      </div>
    </div>
  );
}
