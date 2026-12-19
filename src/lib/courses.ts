import type { Post } from "@/lib/types";

export type Term = { id: number; number: number; starts_on: string; ends_on: string; state: "past" | "ongoing" | "upcoming" };

/** A course taught to my batch in one term. */
export type Course = {
  id: string;
  name: string;
  term_id: number;
  kind: "core" | "elective";
  chosen: boolean; // I've said yes or no (otherwise `taking` is the default)
  taking: boolean;
};

export type MyCourses = { terms: Term[]; courses: Course[] };

/** The post form's choice for things that aren't for a course. */
export const GENERAL = "general";

/** Posts with their course's name. */
export const POST_FIELDS = "*, offering:course_offerings(courses(name))";

export const courseName = (post: Post): string | null => post.offering?.courses?.name ?? null;

export const termLabel = (t: Term) => `Term ${t.number}`;

/** "1 Oct – 31 Dec 2026" */
export function termDates(t: Term) {
  const f = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
  return `${f(t.starts_on)} – ${f(t.ends_on)} ${t.ends_on.slice(0, 4)}`;
}

/** Same rule as the database's name_key: "data-structures" and "Data Structures" are one course. */
export const courseKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9+#]+/g, "");

/** The term to add a course to: the ongoing one, or the next one during a break. */
export const defaultTerm = (terms: Term[]) => terms.find((t) => t.state === "ongoing") ?? terms.find((t) => t.state === "upcoming") ?? terms.at(-1);
