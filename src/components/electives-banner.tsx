"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { GlassCard } from "@/components/glass/glass-card";
import { XIcon } from "@/components/ios/icons";

const KEY = "due:electives-seen";
const seen = (): string[] => JSON.parse(localStorage.getItem(KEY) ?? "[]");

/**
 * Electives are off until you pick them, so their deadlines stay hidden. This says so once for
 * each new one, until you choose or dismiss it.
 */
export function ElectivesBanner({ electives }: { electives: { id: string; name: string }[] }) {
  const [fresh, setFresh] = useState<string[]>([]);
  useEffect(() => {
    try {
      const old = seen();
      setFresh(electives.filter((e) => !old.includes(e.id)).map((e) => e.name));
    } catch {
      setFresh(electives.map((e) => e.name));
    }
  }, [electives]);
  if (!fresh.length) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify([...new Set([...seen(), ...electives.map((e) => e.id)])]));
    } catch {}
    setFresh([]);
  };
  const names = fresh.length > 3 ? `${fresh.slice(0, 2).join(", ")} and ${fresh.length - 2} more` : fresh.join(", ");
  return (
    <div className="mb-6">
      <GlassCard>
        <div className="flex items-center gap-3 p-5">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-neutral-100">Taking {fresh.length === 1 ? "this elective" : "any of these electives"}?</p>
            <p className="text-sm text-neutral-400">{names}. You only see an elective&apos;s deadlines once you pick it.</p>
          </div>
          <Link href="/courses" className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-white px-5 text-[15px] font-semibold text-black">
            Pick
          </Link>
          <button type="button" onClick={dismiss} aria-label="Dismiss" className="flex size-11 shrink-0 items-center justify-center rounded-full text-neutral-500 hover:bg-white/[0.06] hover:text-white">
            <XIcon size={16} />
          </button>
        </div>
      </GlassCard>
    </div>
  );
}
