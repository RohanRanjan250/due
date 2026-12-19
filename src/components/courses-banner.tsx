"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { GlassCard } from "@/components/glass/glass-card";
import { XIcon } from "@/components/ios/icons";

const KEY = "due:courses-seen";
function seen(): string[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}
export function markCoursesSeen(ids: string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...new Set([...seen(), ...ids])]));
  } catch {}
}

/**
 * You only get deadlines for courses you picked, so Home says when that could hide something:
 * nothing picked this term (stays until you pick), or a new course was added (until seen or dismissed).
 */
export function CoursesBanner({ fresh, none }: { fresh: { id: string; name: string }[]; none: boolean }) {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    const old = seen();
    setNames(fresh.filter((c) => !old.includes(c.id)).map((c) => c.name));
  }, [fresh]);
  if (!none && !names.length) return null;

  const list = names.length > 3 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.join(", ");
  return (
    <div className="mb-6">
      <GlassCard>
        <div className="flex items-center gap-3 p-5">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-neutral-100">{none ? "Pick your courses" : names.length === 1 ? "New course added" : "New courses added"}</p>
            <p className="text-sm text-neutral-400">{none ? "You won't see or be reminded of any course's deadlines until you do." : `${list}. Pick ${names.length === 1 ? "it if you take it" : "the ones you take"} to get deadlines and reminders.`}</p>
          </div>
          <Link href="/courses" className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-white px-5 text-[15px] font-semibold text-black">
            Pick
          </Link>
          {!none && (
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => {
                markCoursesSeen(fresh.map((c) => c.id));
                setNames([]);
              }}
              className="flex size-11 shrink-0 items-center justify-center rounded-full text-neutral-500 hover:bg-white/[0.06] hover:text-white"
            >
              <XIcon size={16} />
            </button>
          )}
        </div>
      </GlassCard>
    </div>
  );
}
