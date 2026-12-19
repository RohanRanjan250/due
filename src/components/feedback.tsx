"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { sendFeedback, setFeedbackDone } from "@/app/(app)/feedback-actions";
import { GhostButton, WhiteButton } from "@/components/glass/buttons";
import { GlassCard } from "@/components/glass/glass-card";
import { fieldClass, GlowField } from "@/components/glass/input";
import { unwrap } from "@/lib/action-result";
import { success } from "@/lib/haptics";
import { reloadIfStale } from "@/lib/stale";
import { formatDeadline } from "@/lib/time";

export type Feedback = { id: string; user_name: string | null; body: string; created_at: string; resolved_at: string | null };

/** Settings: write to the admins. */
export function FeedbackForm() {
  const [text, setText] = useState("");
  const [busy, start] = useTransition();
  return (
    <GlassCard>
      <form
        className="p-5 md:p-6"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            try {
              await unwrap(sendFeedback(text));
              setText("");
              success();
              toast.success("Sent to the admins. Thank you.");
            } catch (err) {
              if (!reloadIfStale(err)) toast.error((err as Error).message || "Couldn't send it. Try again.");
            }
          });
        }}
      >
        <label htmlFor="feedback" className="font-semibold text-neutral-100">
          Feedback
        </label>
        <p className="text-sm text-neutral-500">Found a problem or have an idea? Your batch&apos;s admins will see it with your name.</p>
        <GlowField className="mt-4">
          <textarea id="feedback" rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="What could be better?" className={`${fieldClass} resize-none`} />
        </GlowField>
        <WhiteButton type="submit" loading={busy} disabled={!text.trim()} className="mt-3 w-full">
          Send feedback
        </WhiteButton>
      </form>
    </GlassCard>
  );
}

/** Notifications: one piece of feedback. */
export function FeedbackCard({ item }: { item: Feedback }) {
  const [busy, start] = useTransition();
  const done = !!item.resolved_at;
  return (
    <GlassCard glow={!done} className={done ? "opacity-60" : ""}>
      <div className="flex flex-col gap-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate font-semibold text-neutral-100">{item.user_name ?? "Someone"}</p>
            <p className="text-xs text-neutral-500">{formatDeadline(item.created_at)}</p>
          </div>
          <GhostButton
            disabled={busy}
            onClick={() =>
              start(async () => {
                try {
                  await unwrap(setFeedbackDone(item.id, !done));
                } catch (e) {
                  if (!reloadIfStale(e)) toast.error((e as Error).message || "Couldn't update it. Try again.");
                }
              })
            }
          >
            {done ? "Undo" : "Mark done"}
          </GhostButton>
        </div>
        <p className="text-[15px] leading-relaxed break-words whitespace-pre-wrap text-neutral-300">{item.body}</p>
      </div>
    </GlassCard>
  );
}
