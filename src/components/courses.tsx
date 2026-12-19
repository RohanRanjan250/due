"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { addCourse, removeCourse, setTaking, setTermDates, updateCourse, type CourseFields } from "@/app/(app)/course-actions";
import { Switch } from "@/components/animate-ui/components/radix/switch";
import { GhostButton, WhiteButton } from "@/components/glass/buttons";
import { DateField } from "@/components/glass/date-time";
import { GlassCard } from "@/components/glass/glass-card";
import { fieldClass, GlowField, Label } from "@/components/glass/input";
import { Segmented } from "@/components/motion/segmented";
import { unwrap, type ActionResult } from "@/lib/action-result";
import { courseKey, defaultTerm, termDates, termLabel, type Course, type MyCourses, type Term } from "@/lib/courses";
import { success, tap } from "@/lib/haptics";
import { reloadIfStale } from "@/lib/stale";

/** Runs a server action; shows `done` or the error. `then` only runs if it worked. */
function useAction() {
  const [busy, start] = useTransition();
  const run = (fn: () => Promise<ActionResult>, done: string | null, then?: () => void, failed?: () => void) =>
    start(async () => {
      try {
        await unwrap(fn());
        success();
        if (done) toast.success(done);
        then?.();
      } catch (e) {
        if (reloadIfStale(e)) return;
        failed?.();
        toast.error((e as Error).message || "Something went wrong. Try again.");
      }
    });
  return { busy, run };
}

const tag = "shrink-0 rounded-full border px-2 py-px text-[11px]";

function CourseForm({ terms, initial, submitLabel, busy, onSubmit, onCancel }: { terms: Term[]; initial: CourseFields; submitLabel: string; busy: boolean; onSubmit: (c: CourseFields) => void; onCancel: () => void }) {
  const [c, setC] = useState(initial);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(c);
      }}
    >
      <label>
        <span className="mb-2 block text-sm font-medium text-neutral-300">Course name</span>
        <GlowField>
          <input required minLength={2} maxLength={60} value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} placeholder="Database Systems" className={fieldClass} />
        </GlowField>
      </label>
      <label>
        <span className="mb-2 block text-sm font-medium text-neutral-300">Term</span>
        <select value={c.termId} onChange={(e) => setC({ ...c, termId: Number(e.target.value) })} className={fieldClass}>
          {terms.map((t) => (
            <option key={t.id} value={t.id}>
              {termLabel(t)}
              {t.state === "ongoing" ? " (now)" : ""}
            </option>
          ))}
        </select>
      </label>
      <div>
        <Segmented
          value={c.kind}
          onChange={(kind) => setC({ ...c, kind: kind as CourseFields["kind"] })}
          className="grid w-full grid-cols-2"
          options={[
            { value: "core", label: "Core" },
            { value: "elective", label: "Elective" },
          ]}
        />
        <p className="mt-2 text-xs text-neutral-500">{c.kind === "core" ? "On for everyone in the batch. People can turn it off." : "Only for people who pick it."}</p>
      </div>
      <div className="flex gap-2">
        <WhiteButton type="submit" loading={busy} disabled={c.name.trim().length < 2} className="flex-1">
          {submitLabel}
        </WhiteButton>
        <GhostButton type="button" onClick={onCancel}>
          Cancel
        </GhostButton>
      </div>
    </form>
  );
}

function CourseRow({ course, terms, isAdmin }: { course: Course; terms: Term[]; isAdmin: boolean }) {
  const [taking, setLocal] = useState(course.taking);
  const [editing, setEditing] = useState(false);
  const { busy, run } = useAction();

  return (
    <li className="px-5 py-3.5 md:px-6">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-neutral-100">{course.name}</p>
          <p className="mt-1 flex flex-wrap items-center gap-1.5">
            <span className={`${tag} border-white/10 text-neutral-400`}>{course.kind === "core" ? "Core" : "Elective"}</span>
          </p>
        </div>
        {isAdmin && (
          <button type="button" aria-expanded={editing} onClick={() => setEditing(!editing)} className="shrink-0 rounded-full border border-white/10 px-3 py-1 text-xs font-medium text-neutral-300 hover:bg-white/10">
            {editing ? "Close" : "Edit"}
          </button>
        )}
        <Switch
          checked={taking}
          aria-label={`I'm taking ${course.name}`}
          onCheckedChange={(v) => {
            tap(6);
            setLocal(v);
            run(() => setTaking(course.id, v), null, undefined, () => setLocal(!v));
          }}
        />
      </div>
      {editing && (
        <div className="mt-4 border-t border-white/[0.07] pt-4">
          <CourseForm
            terms={terms}
            initial={{ name: course.name, termId: course.term_id, kind: course.kind }}
            submitLabel="Save"
            busy={busy}
            onCancel={() => setEditing(false)}
            onSubmit={(c) => run(() => updateCourse(course.id, c), "Saved", () => setEditing(false))}
          />
          <p className="mt-3 text-xs text-neutral-500">Giving it the name of another course in that term merges the two.</p>
          <div className="mt-3 flex gap-2">
            <GhostButton type="button" tone="danger" disabled={busy} onClick={() => run(() => removeCourse(course.id), "Removed")}>
              Remove
            </GhostButton>
          </div>
        </div>
      )}
    </li>
  );
}

function TermDates({ term, today, onClose }: { term: Term; today: string; onClose: () => void }) {
  const [starts, setStarts] = useState(term.starts_on);
  const [ends, setEnds] = useState(term.ends_on);
  const { busy, run } = useAction();
  return (
    <div className="flex flex-col gap-3 border-b border-white/[0.07] p-5 md:px-6">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label>Starts</Label>
          <DateField name="starts" value={starts} onChange={setStarts} min="2000-01-01" today={today} />
        </div>
        <div>
          <Label>Ends</Label>
          <DateField name="ends" value={ends} onChange={setEnds} min="2000-01-01" today={today} />
        </div>
      </div>
      <WhiteButton loading={busy} onClick={() => run(() => setTermDates(term.id, starts, ends), "Term dates saved", onClose)}>
        Save dates
      </WhiteButton>
      <p className="text-xs text-neutral-500">If this overlaps the next term, later terms move back to fit.</p>
    </div>
  );
}

function TermCard({ term, courses, terms, isAdmin, today }: { term: Term; courses: Course[]; terms: Term[]; isAdmin: boolean; today: string }) {
  const [dates, setDates] = useState(false);
  return (
    <section aria-label={termLabel(term)}>
      {/* overflow-visible so the date popovers aren't clipped by the card */}
      <GlassCard innerClassName="overflow-visible">
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] px-5 py-4 md:px-6">
          <div>
            <h2 className="font-semibold text-neutral-100">
              {termLabel(term)} {term.state === "ongoing" && <span className={`${tag} ml-1 border-green/30 bg-green/10 align-middle text-green`}>Now</span>}
            </h2>
            <p className="text-sm text-neutral-500">{termDates(term)}</p>
          </div>
          {isAdmin && (
            <button type="button" aria-expanded={dates} onClick={() => setDates(!dates)} className="shrink-0 rounded-full border border-white/10 px-3 py-1 text-xs font-medium text-neutral-300 hover:bg-white/10">
              {dates ? "Close" : "Edit dates"}
            </button>
          )}
        </div>
        {dates && <TermDates key={`${term.starts_on}${term.ends_on}`} term={term} today={today} onClose={() => setDates(false)} />}
        {courses.length ? (
          <ul className="divide-y divide-white/[0.06]">
            {courses.map((c) => (
              // Remounted when the server's answer changes, so the switch always starts from it.
              <CourseRow key={`${c.id}:${c.taking}:${c.name}`} course={c} terms={terms} isAdmin={isAdmin} />
            ))}
          </ul>
        ) : (
          <p className="px-5 py-6 text-sm text-neutral-500 md:px-6">{isAdmin ? "No courses here yet." : "No courses here yet. An admin adds them."}</p>
        )}
      </GlassCard>
    </section>
  );
}

export function CoursesView({ terms, courses, isAdmin, today }: MyCourses & { isAdmin: boolean; today: string }) {
  const [adding, setAdding] = useState(false);
  const { busy, run } = useAction();
  const start = defaultTerm(terms);
  const of = (t: Term) => courses.filter((c) => c.term_id === t.id);

  const upcoming = terms.filter((t) => t.state === "upcoming");
  const sections = [
    { title: "This term", terms: terms.filter((t) => t.state === "ongoing") },
    // Only the next one, plus any later term that already has courses.
    { title: "Upcoming", terms: upcoming.filter((t, i) => i === 0 || of(t).length) },
    { title: "Past", terms: terms.filter((t) => t.state === "past" && of(t).length).reverse() },
  ].filter((s) => s.terms.length);

  const add = (c: CourseFields) => {
    const there = courses.some((x) => x.term_id === c.termId && courseKey(x.name) === courseKey(c.name));
    run(
      () => addCourse(c),
      there ? "That course is already in this term." : "Added",
      () => setAdding(false),
    );
  };

  return (
    <div className="flex flex-col gap-8">
      {isAdmin &&
        start &&
        (adding ? (
          <GlassCard>
            <div className="p-5 md:p-6">
              <CourseForm terms={terms} initial={{ name: "", termId: start.id, kind: "core" }} submitLabel="Add course" busy={busy} onSubmit={add} onCancel={() => setAdding(false)} />
            </div>
          </GlassCard>
        ) : (
          <WhiteButton onClick={() => setAdding(true)} className="w-full">
            Add a course
          </WhiteButton>
        ))}
      {sections.map((s) => (
        <div key={s.title} className="flex flex-col gap-3">
          <p className="px-1 text-sm font-medium text-neutral-400">{s.title}</p>
          {s.terms.map((t) => (
            <TermCard key={t.id} term={t} courses={of(t)} terms={terms} isAdmin={isAdmin} today={today} />
          ))}
        </div>
      ))}
    </div>
  );
}
