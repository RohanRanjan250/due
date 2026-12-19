"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { markDone } from "@/app/(app)/actions";
import { AnimatePresence, motion } from "motion/react";
import { Count } from "@/components/count";
import { DeadlineCard } from "@/components/deadline-card";
import { GlowingEffect } from "@/components/ui/glowing-effect";
import { useIslandNext } from "@/components/island";
import { NextUp } from "@/components/next-up";
import { unwrap } from "@/lib/action-result";
import { postSubject } from "@/lib/subject";
import { success, tap } from "@/lib/haptics";
import { reloadIfStale } from "@/lib/stale";
import { formatDeadline, GROUPS, groupOf, type Group } from "@/lib/time";
import type { Post } from "@/lib/types";

type Filter = "today" | "week" | "all" | "tba";

const TILES: { key: Filter; label: string; dot: string }[] = [
  { key: "today", label: "Due today", dot: "var(--red)" },
  { key: "week", label: "This week", dot: "var(--orange)" },
  { key: "all", label: "All upcoming", dot: "var(--tint)" },
  { key: "tba", label: "Date TBA", dot: "var(--yellow)" },
];


function Tile({ label, dot, count, on, onClick }: { label: string; dot: string; count: number; on: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="relative h-full rounded-[20px] border border-sep p-1 text-left">
      <GlowingEffect spread={30} glow disabled={false} proximity={48} inactiveZone={0.01} borderWidth={2} />
      <span
        className={`relative flex h-full flex-col justify-between gap-5 rounded-[16px] border p-4 transition-colors ${
          on ? "border-white/20 bg-white/[0.09]" : "border-white/[0.06] bg-[#0c0c0e]/80 hover:bg-white/[0.04]"
        }`}
      >
        <span className="flex items-center justify-between">
          <span className="size-2 rounded-full" style={{ background: dot, boxShadow: `0 0 12px 2px ${dot}` }} />
          {on && <span className="text-[10px] font-semibold tracking-[0.18em] text-neutral-400">SHOWING</span>}
        </span>
        <span>
          <Count value={count} className="block text-4xl leading-none font-bold text-neutral-50 tabular-nums" />
          <span className="mt-1.5 block text-sm text-neutral-400">{label}</span>
        </span>
      </span>
    </button>
  );
}

export function HomeView({ posts: fetched, doneIds, isAdmin, now: serverNow, back = "/" }: { posts: Post[]; doneIds: string[]; isAdmin: boolean; now: number; back?: string }) {
  const [filter, setFilter] = useState<Filter>("all");
  // Keep time moving while the app stays open: closed deadlines leave the list (they're under Past),
  // and Today/Tomorrow regroup after midnight. Starts from the server's clock so hydration matches.
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const t = setInterval(tick, 15_000);
    return () => clearInterval(t);
  }, []);
  const all = useMemo(() => fetched.filter((p) => !p.deadline || new Date(p.deadline).getTime() > now), [fetched, now]);
  // Drop a card the moment it closes, not up to 15s later (the hero would sit at 00:00:00 meanwhile).
  useEffect(() => {
    const soonest = Math.min(...all.map((p) => (p.deadline ? new Date(p.deadline).getTime() : Infinity)));
    const wait = soonest - Date.now();
    if (!Number.isFinite(wait) || wait > 15_000) return;
    const t = setTimeout(() => setNow(Date.now()), Math.max(0, wait) + 100);
    return () => clearTimeout(t);
  }, [all]);
  // Optimistic done marks on top of what the server sent.
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [, start] = useTransition();
  const isDone = (id: string) => overrides[id] ?? doneIds.includes(id);
  const posts = all.filter((p) => !isDone(p.id));
  const donePosts = all.filter((p) => isDone(p.id));
  const toggle = (p: Post) => {
    const next = !isDone(p.id);
    tap(8);
    setOverrides((o) => ({ ...o, [p.id]: next }));
    start(async () => {
      try {
        await unwrap(markDone(p.id, next));
        if (next) {
          success();
          toast.success("Done. No more reminders for this one.");
        }
      } catch (e) {
        if (reloadIfStale(e)) return;
        setOverrides((o) => ({ ...o, [p.id]: !next }));
        toast.error((e as Error).message || "Couldn't save that. Try again.");
      }
    });
  };

  // "/?post=<id>" (a notification, the AZARO widget): that card, scrolled to and outlined for a moment
  const [focused, setFocused] = useState<string | null>(null);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("post");
    if (!id) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("post");
    window.history.replaceState(null, "", url.pathname + url.search);
    const known = all.some((p) => p.id === id);
    if (!known) {
      toast("That deadline has passed or isn't in your list any more.");
      return;
    }
    setFilter("all");
    setFocused(id);
    const t1 = setTimeout(() => document.getElementById(`post-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 350);
    const t2 = setTimeout(() => setFocused(null), 3200);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
    // only on arrival
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const ring = (id: string) => (focused === id ? "rounded-[22px] outline outline-2 outline-offset-4 outline-white/50 transition-[outline-color] duration-500" : "rounded-[22px] outline outline-2 outline-offset-4 outline-transparent transition-[outline-color] duration-700");

  const { groups, counts } = useMemo(() => {
    const groups = new Map<Group, Post[]>();
    for (const p of posts) {
      const g = groupOf(p.deadline, now);
      groups.set(g, [...(groups.get(g) ?? []), p]);
    }
    const n = (g: Group) => groups.get(g)?.length ?? 0;
    return { groups, counts: { today: n("Today"), week: n("Today") + n("Tomorrow") + n("This week"), all: posts.length, tba: n("Date TBA") } as Record<Filter, number> };
  }, [posts, now]);

  const next = posts.find((p) => p.deadline);
  const nextSubject = next ? postSubject(next) : null;
  useIslandNext(
    next && nextSubject
      ? { title: next.title, url: next.url, deadline: next.deadline!, when: formatDeadline(next.deadline), label: nextSubject.label, color: nextSubject.color }
      : null,
  );
  const visible: Group[] = filter === "today" ? ["Today"] : filter === "week" ? ["Today", "Tomorrow", "This week"] : filter === "tba" ? ["Date TBA"] : [...GROUPS];
  const shown = visible.filter((g) => groups.has(g));
  const editHref = (p: Post) => (isAdmin ? `/posts/${p.id}/edit?back=${encodeURIComponent(back)}` : undefined);

  return (
    <>
      {/* Bento: hero + four filter tiles */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3 md:gap-4">
        <div className="md:col-span-2 md:row-span-2">
          {next ? (
            <NextUp title={next.title} url={next.url} deadline={next.deadline!} when={formatDeadline(next.deadline)} subject={postSubject(next)} initialNow={now} />
          ) : (
            <div className="flex h-full min-h-56 flex-col items-center justify-center rounded-[22px] border border-dashed border-white/10 p-8 text-center">
              <p className="text-chrome text-2xl font-bold">You&apos;re all clear.</p>
              <p className="mt-2 text-sm text-neutral-400">Nothing&apos;s due. Seen a deadline others might miss?</p>
              <Link href="/new" className="mt-5 rounded-full bg-white px-5 py-2 text-sm font-semibold text-black transition-transform active:scale-95">
                Post a deadline
              </Link>
            </div>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3 md:col-span-1 md:row-span-2 md:gap-4">
          {TILES.map((t) => (
            <Tile key={t.key} label={t.label} dot={t.dot} count={counts[t.key]} on={filter === t.key} onClick={() => (tap(6), setFilter(t.key))} />
          ))}
        </div>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={filter} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2 }} className="mt-10">
          {posts.length > 0 && shown.length === 0 && <p className="py-12 text-center text-sm text-neutral-500">Nothing in this list right now.</p>}
          {shown.length > 0 && (
            <>
              <h3 className="mb-4 flex items-center gap-3 text-sm font-medium text-neutral-400">
                {TILES.find((t) => t.key === filter)?.label}
                <span className="h-px flex-1 bg-gradient-to-r from-white/15 to-transparent" />
                <span className="tabular-nums text-neutral-600">{counts[filter]}</span>
              </h3>
              {/* One grid, soonest first: each card already shows its date and countdown. */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:gap-4 lg:grid-cols-3">
                {shown
                  .flatMap((g) => groups.get(g)!)
                  .map((p, i) => (
                    <motion.div
                      key={p.id}
                      id={`post-${p.id}`}
                      className={ring(p.id)}
                      initial={{ opacity: 0, y: 14 }}
                      animate={{ opacity: 1, y: 0 }}
                      whileHover={{ y: -3 }}
                      transition={{ delay: Math.min(i, 8) * 0.04, type: "spring", stiffness: 300, damping: 28 }}
                    >
                      <DeadlineCard post={p} editHref={editHref(p)} onDone={() => toggle(p)} />
                    </motion.div>
                  ))}
              </div>
            </>
          )}
        </motion.div>
      </AnimatePresence>

      {donePosts.length > 0 && (
        <section className="mt-12">
          <h3 className="mb-4 flex items-center gap-3 text-sm font-medium text-neutral-500">
            Done
            <span className="h-px flex-1 bg-gradient-to-r from-white/10 to-transparent" />
            <span className="tabular-nums text-neutral-600">{donePosts.length}</span>
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:gap-4 lg:grid-cols-3">
            <AnimatePresence initial={false}>
              {donePosts.map((p) => (
                <motion.div key={p.id} id={`post-${p.id}`} className={ring(p.id)} layout initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}>
                  <DeadlineCard post={p} done editHref={editHref(p)} onDone={() => toggle(p)} />
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </section>
      )}
    </>
  );
}
