"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { savePost, type FormState } from "@/app/(app)/actions";
import { AutoHeight } from "@/components/animate-ui/primitives/effects/auto-height";
import { Switch } from "@/components/animate-ui/components/radix/switch";
import { GlowButton } from "@/components/glass/buttons";
import { GlassCard } from "@/components/glass/glass-card";
import { CourseField } from "@/components/course-picker";
import { DateField, TimeField } from "@/components/glass/date-time";
import { fieldClass, GlowField, Label } from "@/components/glass/input";
import { PageHead } from "@/components/glass/page-head";
import { Segmented } from "@/components/motion/segmented";
import { GENERAL, type MyCourses } from "@/lib/courses";
import { reach } from "@/lib/groups";
import { DEFAULT_SUBJECT, subjectOf } from "@/lib/subject";
import { todayIST } from "@/lib/time";

export const DRAFT_KEY = "due:new-post-draft";

type Defaults = { id?: string; title?: string; url?: string; note?: string | null; date?: string; time?: string; tba?: boolean; audience?: string; course?: string };

export function PostForm({
  defaults = {},
  minDate,
  heading,
  submitLabel,
  back = "/",
  hint,
  groups = [],
  courses,
  canAddCourse = false,
}: {
  defaults?: Defaults;
  minDate: string;
  heading: string;
  submitLabel: string;
  back?: string;
  hint?: string;
  groups?: string[];
  courses: MyCourses;
  canAddCourse?: boolean;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(savePost, {});
  const [hasDate, setHasDate] = useState(!(defaults.tba ?? false));
  const [date, setDate] = useState(defaults.date ?? "");
  const [time, setTime] = useState(defaults.time ?? "23:59");
  const [title, setTitle] = useState(defaults.title ?? "");
  // Controlled: React resets a form after its action runs, which wiped these after a validation error.
  const [url, setUrl] = useState(defaults.url ?? "");
  const [note, setNote] = useState(defaults.note ?? "");
  const [audience, setAudience] = useState(defaults.audience ?? "all");
  const [course, setCourse] = useState(defaults.course ?? "");
  const subject = subjectOf(title);
  const taken = courses.courses.find((c) => c.id === course)?.name ?? null;

  // New posts keep a draft for this tab, so a reload (e.g. onto a new version while you were
  // copying the link from another app) doesn't lose what you typed. Cleared once it's posted.
  const isNew = !defaults.id;
  const restored = useRef(false);
  const known = useRef(new Set(courses.courses.map((c) => c.id))); // a drafted course may be gone by now
  useEffect(() => {
    if (!isNew) return;
    try {
      const d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? "null");
      if (d) {
        setTitle(d.title ?? "");
        setUrl(d.url ?? "");
        setNote(d.note ?? "");
        if (d.date && d.date >= minDate) setDate(d.date);
        if (d.time) setTime(d.time);
        if (typeof d.hasDate === "boolean") setHasDate(d.hasDate);
        if (d.audience) setAudience(d.audience);
        if (d.course === GENERAL || known.current.has(d.course)) setCourse(d.course);
      }
    } catch {}
    restored.current = true;
  }, [isNew, minDate]);
  useEffect(() => {
    if (!isNew || !restored.current) return;
    try {
      if (title || url || note) sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ title, url, note, date, time, hasDate, audience, course }));
      else sessionStorage.removeItem(DRAFT_KEY);
    } catch {}
  }, [isNew, title, url, note, date, time, hasDate, audience, course]);

  return (
    <div className="mx-auto max-w-2xl">
      <PageHead
        title={heading}
        subtitle={hint}
        right={
          <Link
            href={back}
            onClick={() => {
              try {
                if (isNew) sessionStorage.removeItem(DRAFT_KEY); // Cancel means discard
              } catch {}
            }}
            className="mb-1 shrink-0 rounded-full border border-white/10 px-4 py-1.5 text-sm text-neutral-300 hover:bg-white/[0.06]">
            Cancel
          </Link>
        }
      />
      {/* overflow-visible so the date and time popovers aren't clipped by the card */}
      <GlassCard innerClassName="overflow-visible">
        <form action={action} className="flex flex-col gap-6 p-5 md:p-8">
          {defaults.id && <input type="hidden" name="id" value={defaults.id} />}
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="tba" value={hasDate ? "" : "on"} />
          <input type="hidden" name="audience" value={audience} />

          <div>
            <Label htmlFor="title">What&apos;s due?</Label>
            <GlowField>
              <input id="title" name="title" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="DSA Assignment 4" className={`${fieldClass} text-lg font-medium`} autoFocus={!defaults.id} />
            </GlowField>
            <AnimatePresence initial={false}>
              {!taken && subject !== DEFAULT_SUBJECT && (
                <motion.p initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="mt-2 flex items-center gap-2 text-xs text-neutral-400">
                  <span className="size-1.5 rounded-full" style={{ background: subject.color, boxShadow: `0 0 8px 1px ${subject.color}` }} />
                  Tagged {subject.label}
                </motion.p>
              )}
            </AnimatePresence>
          </div>

          <div>
            <Label htmlFor="course">Course</Label>
            <CourseField name="course" value={course} onChange={setCourse} canAdd={canAddCourse} {...courses} />
          </div>

          <div>
            <Label htmlFor="url">Link</Label>
            <GlowField>
              <input id="url" name="url" required inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Any link: GitHub, Forms, Classroom, Drive…" className={fieldClass} />
            </GlowField>
          </div>

          <div>
            <span className="mb-2 block text-sm font-medium text-neutral-300">For</span>
            <Segmented
              value={audience}
              onChange={setAudience}
              className={`grid w-full ${["grid-cols-2", "grid-cols-3", "grid-cols-4", "grid-cols-5"][Math.min(groups.length, 3)]}`}
              itemClassName="whitespace-nowrap px-2"
              options={[
                { value: "all", label: groups.length ? "Both" : "Everyone" },
                ...groups.map((g) => ({ value: g, label: `Group ${g}` })),
                { value: "bits", label: "BITS" },
              ]}
            />
            <p className="mt-2 text-xs text-neutral-500">
              {reach(audience, taken)} will see it and get reminders.{audience === "bits" && " It's tagged BITS."}
            </p>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-medium text-neutral-300">Deadline</span>
              <label className="flex cursor-pointer items-center gap-3 text-sm text-neutral-400">
                Has a date
                <Switch checked={hasDate} onCheckedChange={setHasDate} aria-label="Has a deadline date" />
              </label>
            </div>
            <AutoHeight deps={[hasDate]} style={{ overflow: "visible" }}>
              <AnimatePresence mode="popLayout" initial={false}>
                {hasDate ? (
                  <motion.div key="d" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="grid grid-cols-[1fr_auto] gap-3 p-0.5">
                    <DateField name="date" value={date} onChange={setDate} min={minDate} today={todayIST()} />
                    <TimeField name="time" value={time} onChange={setTime} />
                  </motion.div>
                ) : (
                  <motion.p key="t" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="rounded-xl border border-dashed border-yellow/30 bg-yellow/[0.05] px-4 py-3 text-sm text-yellow">
                    Posted as <b>date TBA</b>. When you add the date later, everyone is notified.
                  </motion.p>
                )}
              </AnimatePresence>
            </AutoHeight>
            {hasDate && <p className="mt-2 text-xs text-neutral-500">Indian time. Reminders every 3 hours during the last 24, quiet from 1 to 7 AM.</p>}
          </div>

          <div>
            <Label htmlFor="note">
              Note <span className="text-neutral-500">· optional</span>
            </Label>
            <GlowField>
              <textarea id="note" name="note" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Submit as PDF, one per group…" className={`${fieldClass} resize-none`} />
            </GlowField>
          </div>

          <AnimatePresence>
            {state.error && (
              <motion.p role="alert" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0, x: [0, -6, 6, -3, 3, 0] }} exit={{ opacity: 0 }} className="rounded-xl border border-red/25 bg-red/[0.07] px-4 py-3 text-sm text-red">
                {state.error}
              </motion.p>
            )}
          </AnimatePresence>

          <GlowButton type="submit" loading={pending} disabled={!title.trim()} className="w-full">
            {submitLabel} →
          </GlowButton>
        </form>
      </GlassCard>
    </div>
  );
}
