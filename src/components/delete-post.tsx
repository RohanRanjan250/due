"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { deletePost } from "@/app/(app)/actions";
import { HoldToConfirmButton } from "@/components/spectrumui/hold-to-confirm";
import { unwrap } from "@/lib/action-result";
import { success } from "@/lib/haptics";
import { reloadIfStale } from "@/lib/stale";

/** Bottom of the edit screen: press and hold to delete the post for everyone. */
export function DeletePost({ id, back, live }: { id: string; back: string; live: boolean }) {
  const router = useRouter();
  const [attempt, setAttempt] = useState(0); // remounts the button after a failure so it can be held again
  return (
    <div className="mx-auto mt-6 flex max-w-2xl flex-col items-center gap-2">
      <HoldToConfirmButton
        key={attempt}
        size="lg"
        label={live ? "Hold to delete" : "Hold to withdraw"}
        confirmedLabel={live ? "Deleted" : "Withdrawn"}
        resetDelay={0}
        className="w-full justify-center rounded-full"
        onConfirm={async () => {
          try {
            await unwrap(deletePost(id));
            success();
            toast.success(live ? "Deleted" : "Withdrawn");
            router.replace(back.startsWith("/posts/") ? "/" : back);
          } catch (e) {
            if (reloadIfStale(e)) return;
            toast.error((e as Error).message || "Couldn't delete it. Try again.");
            setAttempt((n) => n + 1);
          }
        }}
      />
      <p className="text-xs text-neutral-500">{live ? "Removes it for everyone and stops its reminders." : "Removes it from the queue."}</p>
    </div>
  );
}
