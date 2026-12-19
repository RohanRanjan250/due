"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { addCourse } from "@/app/(app)/course-actions";
import { Floating, usePopover } from "@/components/glass/date-time";
import { fieldClass } from "@/components/glass/input";
import { Spinner } from "@/components/ios/spinner";
import { courseKey, defaultTerm, GENERAL, termLabel, type Course, type MyCourses } from "@/lib/courses";
import { tap } from "@/lib/haptics";
import { reloadIfStale } from "@/lib/stale";
import { cn } from "@/lib/utils";

/** Which course a deadline is for: mine first, then the batch's others, or General. Admins can add a missing one here. Writes a hidden `name` input. */
export function CourseField({ name, value, onChange, terms, courses, canAdd }: MyCourses & { canAdd: boolean; name: string; value: string; onChange: (id: string) => void }) {
  const { open, setOpen, ref, panelRef } = usePopover();
  const [query, setQuery] = useState("");
  const [adding, start] = useTransition();

  const term = defaultTerm(terms);
  const termOf = new Map(terms.map((t) => [t.id, t]));
  // Finished terms are left out, except for the course this post already has.
  const usable = courses.filter((c) => c.id === value || termOf.get(c.term_id)?.state !== "past").sort((a, b) => a.term_id - b.term_id || a.name.localeCompare(b.name));
  const key = courseKey(query);
  const matches = usable.filter((c) => courseKey(c.name).includes(key));
  const sections = [
    { title: "Your courses", items: matches.filter((c) => c.taking) },
    { title: "Other courses in your batch", items: matches.filter((c) => !c.taking) },
  ].filter((s) => s.items.length);
  const addable = canAdd && key.length >= 2 && term && !usable.some((c) => courseKey(c.name) === key);
  const selected = courses.find((c) => c.id === value);

  const pick = (id: string) => {
    tap(6);
    onChange(id);
    setQuery("");
    setOpen(false);
  };
  const add = () =>
    start(async () => {
      try {
        const { id, error } = await addCourse({ name: query, termId: term!.id, kind: "core" });
        if (error || !id) throw new Error(error ?? "Couldn't add it. Try again.");
        pick(id);
      } catch (e) {
        if (!reloadIfStale(e)) toast.error((e as Error).message);
      }
    });

  const row = "flex w-full shrink-0 items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors";
  const option = (id: string, label: string, hint?: string | null) => (
    <button key={id} type="button" aria-pressed={value === id} onClick={() => pick(id)} className={cn(row, value === id ? "bg-white font-semibold text-black" : "text-neutral-200 hover:bg-white/10")}>
      <span className="truncate">{label}</span>
      {hint && <span className={cn("shrink-0 text-xs", value === id ? "text-neutral-600" : "text-neutral-500")}>{hint}</span>}
    </button>
  );
  const hint = (c: Course) => {
    const t = termOf.get(c.term_id);
    return t && t.state !== "ongoing" ? termLabel(t) : null;
  };

  return (
    <div ref={ref} className="relative">
      <input type="hidden" name={name} value={value} />
      <button type="button" id="course" onClick={() => setOpen(!open)} aria-haspopup="dialog" aria-expanded={open} className={cn(fieldClass, "flex items-center justify-between gap-3 text-left")}>
        <span className={cn("truncate", value ? "text-white" : "text-neutral-600")}>{value === GENERAL ? "General, not a course" : (selected?.name ?? "Pick a course")}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0 text-neutral-500">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      <Floating open={open} anchor={ref} panelRef={panelRef} align="left" width={380} label="Choose a course">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          maxLength={60}
          placeholder={canAdd ? "Search, or type a new course" : "Search courses"}
          aria-label="Search courses"
          className={cn(fieldClass, "py-2.5")}
        />
        <div className="mt-2 flex max-h-64 flex-col gap-0.5 overflow-y-auto overscroll-contain">
          {sections.map((s) => (
            <div key={s.title} role="group" aria-label={s.title} className="flex flex-col gap-0.5">
              <p className="px-3 pt-2 pb-1 text-[11px] font-medium tracking-wide text-neutral-500">{s.title}</p>
              {s.items.map((c) => option(c.id, c.name, hint(c)))}
            </div>
          ))}
          {addable && (
            <button type="button" disabled={adding} onClick={add} className={cn(row, "text-tint hover:bg-white/10")}>
              <span className="truncate">Add “{query.trim()}”</span>
              {adding ? <Spinner size={14} /> : <span className="shrink-0 text-xs text-neutral-500">{termLabel(term)}</span>}
            </button>
          )}
          {!canAdd && !sections.length && <p className="px-3 py-3 text-sm text-neutral-500">{key ? "No course by that name." : "No courses yet."} Ask an admin to add it, or use General.</p>}
        </div>
        <div className="mt-2 border-t border-white/[0.07] pt-2">{option(GENERAL, "General, not a course", "Forms, events")}</div>
      </Floating>
    </div>
  );
}
