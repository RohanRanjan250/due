"use client";

import { toast } from "sonner";
import { GhostButton } from "@/components/glass/buttons";
import { GlassCard } from "@/components/glass/glass-card";
import { CalendarIcon } from "@/components/ios/icons";

/** Settings card: copies the private calendar feed link. */
export function CalendarFeedSetting({ url }: { url: string }) {
  return (
    <GlassCard>
      <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between md:p-6">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-tint">
            <CalendarIcon size={20} />
          </span>
          <div>
            <p className="font-semibold text-neutral-100">Calendar feed</p>
            <p className="text-sm text-neutral-500">Private link. Anyone with it can see your deadlines.</p>
          </div>
        </div>
        <GhostButton
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url);
              toast.success("Link copied.");
            } catch {
              toast.error("Couldn't copy. Long-press the address in the page instead.");
            }
          }}
        >
          Copy link
        </GhostButton>
      </div>
    </GlassCard>
  );
}
