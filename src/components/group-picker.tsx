"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { toast } from "sonner";
import { setGroup } from "@/app/(app)/actions";
import { Segmented } from "@/components/motion/segmented";
import { Spinner } from "@/components/ios/spinner";
import { unwrap } from "@/lib/action-result";
import { tap } from "@/lib/haptics";
import { reloadIfStale } from "@/lib/stale";

/** First sign-in: one big glass card per group. */
export function GroupChoice({ groups }: { groups: string[] }) {
  const router = useRouter();
  const [picked, setPicked] = useState<string | null>(null);
  const [, start] = useTransition();

  const choose = (g: string) => {
    tap(8);
    setPicked(g);
    start(async () => {
      try {
        await unwrap(setGroup(g));
        router.replace("/");
      } catch (e) {
        if (reloadIfStale(e)) return;
        setPicked(null);
        toast.error((e as Error).message || "Couldn't save that. Try again.");
      }
    });
  };

  return (
    <div className="grid w-full max-w-md grid-cols-2 gap-3">
      {groups.map((g, i) => (
        <motion.button
          key={g}
          type="button"
          disabled={!!picked}
          onClick={() => choose(g)}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 + i * 0.08 }}
          whileTap={{ scale: 0.97 }}
          className={`group relative rounded-[22px] border p-1.5 text-left transition-colors ${
            picked === g ? "border-white/40" : "border-white/10 hover:border-white/25"
          } disabled:cursor-default`}
        >
          <span className="flex aspect-square flex-col justify-between rounded-[17px] border border-white/[0.06] bg-[#0c0c0e]/80 p-5">
            <span className="text-[11px] font-semibold tracking-[0.2em] text-neutral-500">GROUP</span>
            <span className="flex items-end justify-between">
              <span className="text-chrome text-7xl leading-none font-bold">{g}</span>
              {picked === g && <Spinner size={18} />}
            </span>
          </span>
        </motion.button>
      ))}
    </div>
  );
}

/** Settings: change group later. */
export function GroupSetting({ groups, current }: { groups: string[]; current: string | null }) {
  const [value, setValue] = useState(current);
  const [, start] = useTransition();
  return (
    <Segmented
      value={value}
      options={groups.map((g) => ({ value: g, label: `Group ${g}` }))}
      onChange={(g) => {
        if (g === value) return;
        const prev = value;
        setValue(g);
        start(async () => {
          try {
            await unwrap(setGroup(g));
            toast.success(`You're in Group ${g}`);
          } catch (e) {
            if (reloadIfStale(e)) return;
            setValue(prev);
            toast.error((e as Error).message || "Couldn't save that. Try again.");
          }
        });
      }}
    />
  );
}
